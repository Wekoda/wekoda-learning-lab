"""Benchmark de modelos de transcrição (WhisperX via Watch local) sobre os mesmos arquivos.

Para cada modelo × arquivo: tempo de parede, memória de pico (amostrada de fora), número de segmentos,
WER (se houver transcrição de referência .txt) e qualidade dos timestamps. Saída em JSON e Markdown.

Memória (só biblioteca padrão; psutil não está no PC e não será instalado):
- Windows: um único PowerShell auxiliar consulta `Get-CimInstance Win32_Process` a cada ~0,5 s e soma o
  WorkingSetSize do processo da Watch e de todos os descendentes (a Watch chama whisperx.exe). Também guarda o
  maior PeakWorkingSetSize de um processo da árvore (pico exato daquele processo, medido pelo Windows).
- Linux: o mesmo pela /proc (VmRSS somado da árvore; VmHWM do maior processo).
- Outros sistemas: memória não medida (registrar externamente).
A soma amostrada pode perder picos mais curtos que o intervalo; por isso as duas medidas são registradas.

Resultado de benchmark não valida transcrição nenhuma: a saída de qualquer modelo continua sendo ASR.
"""
from __future__ import annotations

import json
import os
import platform
import re
import shutil
import subprocess
import sys
import threading
import time
import unicodedata
import wave
from dataclasses import dataclass, field
from pathlib import Path

from . import transcribe
from .adapters import watch

# ------------------------------------------------------------------------------------------------ WER


# Apóstrofos (', ’, ‘, ʼ, `, ´) e hífens dentro da palavra (-, ‐, ‑) são apagados, juntando a palavra; o hífen
# solto ("Hin- und") vira espaço como o resto da pontuação; hífen suave (U+00AD) some. A mesma regra vale para
# referência e hipótese: "geht's" e "gehts" são a mesma palavra; "E-Mail" e "Email" também.
_APOSTROPHES = re.compile(r"['\u2019\u2018\u02bc`\u00b4]")
_INNER_HYPHEN = re.compile(r"(?<=\w)[-\u2010\u2011](?=\w)")


def normalize_words(text: str) -> list[str]:
    """Palavras para o WER: NFC, minúsculas, sem pontuação. `lower()` (e não `casefold()`) mantém ä/ö/ü/ß:
    'Straße' e 'Strasse' contam como palavras diferentes, como na ortografia alemã. Apóstrofo e hífen interno
    juntam a palavra dos dois lados (ver _APOSTROPHES/_INNER_HYPHEN). Números por extenso × algarismos e
    "E-Mail" × "E Mail" continuam contando como erro."""
    t = unicodedata.normalize("NFC", text).lower().replace("\u00ad", "")
    t = _APOSTROPHES.sub("", t)
    t = _INNER_HYPHEN.sub("", t)
    t = re.sub(r"[^\w\s]|_", " ", t)
    return t.split()


def wer(reference: str, hypothesis: str) -> dict:
    """Word error rate = (S + D + I) / N pela distância de edição entre palavras normalizadas."""
    ref, hyp = normalize_words(reference), normalize_words(hypothesis)
    n, m = len(ref), len(hyp)
    # cada célula: (custo, substituições, deleções, inserções); duas linhas bastam
    prev = [(j, 0, 0, j) for j in range(m + 1)]
    for i in range(1, n + 1):
        cur = [(i, 0, i, 0)] + [None] * m  # type: ignore[list-item]
        for j in range(1, m + 1):
            if ref[i - 1] == hyp[j - 1]:
                cur[j] = prev[j - 1]
                continue
            sub, dele, ins = prev[j - 1], prev[j], cur[j - 1]
            best = min(sub[0], dele[0], ins[0])
            if sub[0] == best:
                cur[j] = (sub[0] + 1, sub[1] + 1, sub[2], sub[3])
            elif dele[0] == best:
                cur[j] = (dele[0] + 1, dele[1], dele[2] + 1, dele[3])
            else:
                cur[j] = (ins[0] + 1, ins[1], ins[2], ins[3] + 1)
        prev = cur
    cost, s, d, ins = prev[m]
    return {"wer": (cost / n) if n else (0.0 if m == 0 else 1.0), "substitutions": s, "deletions": d, "insertions": ins,
            "ref_words": n, "hyp_words": m}


# ------------------------------------------------------------------------------------------ timestamps


def timestamp_quality(cues: list[tuple[float, float, str]], duration_s: float | None = None) -> dict:
    """Coerência dos tempos: segmentos válidos (fim ≥ início ≥ 0), inícios monotônicos, sobreposições,
    segmentos além da duração, maior lacuna e cobertura (união dos intervalos ÷ duração)."""
    invalid = sum(1 for s, e, _ in cues if s < 0 or e < s)
    non_mono = sum(1 for a, b in zip(cues, cues[1:]) if b[0] < a[0])
    overlaps = sum(1 for a, b in zip(cues, cues[1:]) if b[0] < a[1] - 0.05)
    beyond = sum(1 for _, e, _ in cues if duration_s is not None and e > duration_s + 1.0)
    spans = sorted((max(0.0, s), max(s, e)) for s, e, _ in cues if e >= s)
    if duration_s is not None:
        spans = [(min(s, duration_s), min(e, duration_s)) for s, e in spans]
    union, reach, max_gap = 0.0, 0.0, 0.0
    for s, e in spans:
        if s > reach:
            max_gap = max(max_gap, s - reach)
        if e > reach:
            union += e - max(s, reach)
            reach = e
    if duration_s is not None and duration_s > reach:
        max_gap = max(max_gap, duration_s - reach)
    return {"segments": len(cues), "invalid": invalid, "non_monotonic": non_mono, "overlaps": overlaps,
            "beyond_duration": beyond, "monotonic": non_mono == 0 and invalid == 0,
            "coverage": round(union / duration_s, 4) if duration_s else None, "max_gap_s": round(max_gap, 3)}


def media_duration(path: Path) -> float | None:
    """Duração do áudio: WAV pela biblioteca padrão; outros formatos pelo ffprobe, se estiver no PATH."""
    if path.suffix.lower() == ".wav":
        try:
            with wave.open(str(path), "rb") as w:
                return w.getnframes() / float(w.getframerate())
        except (wave.Error, EOFError, OSError):
            pass
    exe = shutil.which("ffprobe")
    if exe:
        try:
            r = subprocess.run([exe, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
                               capture_output=True, text=True, timeout=60)
            return float(r.stdout.strip())
        except (ValueError, OSError, subprocess.SubprocessError):
            return None
    return None


# --------------------------------------------------------------------------------------------- memória

PS_SCRIPT = r"""
$ErrorActionPreference = 'SilentlyContinue'
$root = [uint32]__PID__
while ($true) {
  $all = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,WorkingSetSize,PeakWorkingSetSize)
  if (-not ($all | Where-Object { $_.ProcessId -eq $root })) { break }
  $ids = New-Object 'System.Collections.Generic.List[uint32]'
  $ids.Add($root)
  $i = 0
  while ($i -lt $ids.Count) {
    $p = $ids[$i]
    foreach ($c in $all) { if ($c.ParentProcessId -eq $p -and -not $ids.Contains([uint32]$c.ProcessId)) { $ids.Add([uint32]$c.ProcessId) } }
    $i++
  }
  $sum = [uint64]0; $peak = [uint64]0
  foreach ($c in $all) {
    if ($ids.Contains([uint32]$c.ProcessId)) {
      $sum += [uint64]$c.WorkingSetSize
      $pk = [uint64]$c.PeakWorkingSetSize * 1024
      if ($pk -gt $peak) { $peak = $pk }
    }
  }
  [Console]::Out.WriteLine("$sum $peak $($ids.Count)")
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds __MS__
}
"""


class MemorySampler:
    """Amostra a memória da árvore de processos a partir de `pid` até `stop()`."""

    def __init__(self, pid: int, interval_s: float = 0.5):
        self.pid, self.interval = pid, interval_s
        self.peak_tree = 0          # maior soma amostrada de working set/RSS da árvore (bytes)
        self.peak_single = 0        # maior pico de um processo da árvore (PeakWorkingSetSize / VmHWM, bytes)
        self.max_procs = 0
        self.samples = 0
        self.method = "none"
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._ps: subprocess.Popen | None = None

    def start(self) -> "MemorySampler":
        if os.name == "nt":
            self.method = "windows-cim-sampling"
            self._thread = threading.Thread(target=self._windows, daemon=True)
        elif Path("/proc/self/status").exists():
            self.method = "linux-proc-sampling"
            self._thread = threading.Thread(target=self._linux, daemon=True)
        else:
            return self
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        if self._ps and self._ps.poll() is None:
            self._ps.terminate()
        if self._thread:
            self._thread.join(timeout=10)

    def _add(self, tree: int, single: int, procs: int) -> None:
        self.samples += 1
        self.peak_tree = max(self.peak_tree, tree)
        self.peak_single = max(self.peak_single, single)
        self.max_procs = max(self.max_procs, procs)

    def _windows(self) -> None:
        script = PS_SCRIPT.replace("__PID__", str(int(self.pid))).replace("__MS__", str(int(self.interval * 1000)))
        try:
            self._ps = subprocess.Popen(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
                                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        except OSError:
            self.method = "none (powershell indisponível)"
            return
        assert self._ps.stdout is not None
        for line in self._ps.stdout:
            parts = line.split()
            if len(parts) == 3 and all(p.isdigit() for p in parts):
                self._add(int(parts[0]), int(parts[1]), int(parts[2]))
            if self._stop.is_set():
                break

    def _linux(self) -> None:
        while not self._stop.is_set():
            tree = proc_tree(self.pid)
            if not tree:
                break
            total = peak = 0
            for p in tree:
                rss, hwm = _proc_mem(p)
                total += rss
                peak = max(peak, hwm)
            self._add(total, peak, len(tree))
            self._stop.wait(self.interval)


def proc_tree(root: int) -> list[int]:
    """PIDs da árvore a partir de `root` pela /proc (Linux)."""
    children: dict[int, list[int]] = {}
    alive = set()
    for d in Path("/proc").iterdir():
        if not d.name.isdigit():
            continue
        try:
            stat = (d / "stat").read_text()
        except OSError:
            continue
        ppid = int(stat[stat.rindex(")") + 2:].split()[1])
        alive.add(int(d.name))
        children.setdefault(ppid, []).append(int(d.name))
    if root not in alive:
        return []
    out, i = [root], 0
    while i < len(out):
        for c in children.get(out[i], []):
            if c not in out:
                out.append(c)
        i += 1
    return out


def _proc_mem(pid: int) -> tuple[int, int]:
    rss = hwm = 0
    try:
        for line in Path(f"/proc/{pid}/status").read_text().splitlines():
            if line.startswith("VmRSS:"):
                rss = int(line.split()[1]) * 1024
            elif line.startswith("VmHWM:"):
                hwm = int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    return rss, hwm


class MeasuredExecutor:
    """Executor para watch.run: roda o processo medindo tempo de parede e memória de pico da árvore."""

    def __init__(self, interval_s: float = 0.5):
        self.interval = interval_s
        self.metrics: dict = {}

    def __call__(self, args: list[str], env: dict[str, str], timeout: float):
        t0 = time.perf_counter()
        p = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",  # noqa: S603
                             errors="replace", env=env)
        sampler = MemorySampler(p.pid, self.interval).start()
        try:
            out, err = p.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            p.kill()
            p.communicate()
            raise
        finally:
            sampler.stop()
            self.metrics = {"wall_s": round(time.perf_counter() - t0, 3), "peak_tree_bytes": sampler.peak_tree or None,
                            "peak_single_process_bytes": sampler.peak_single or None, "max_processes": sampler.max_procs,
                            "memory_samples": sampler.samples, "memory_method": sampler.method}
        return subprocess.CompletedProcess(args, p.returncode, out, err)


# ------------------------------------------------------------------------------------------- execução


@dataclass
class Item:
    file: Path
    lang: str
    ref: Path | None = None
    label: str | None = None
    source: str | None = None
    duration_s: float | None = None
    start: str | None = None
    end: str | None = None
    extra: dict = field(default_factory=dict)


def load_manifest(path: Path) -> list[Item]:
    """JSON: [{"file": "...", "lang": "de", "ref": "....txt", "label": "...", "source": "...", "duration_s": 60}].
    Caminhos relativos são relativos ao manifesto."""
    base = path.parent
    data = json.loads(path.read_text(encoding="utf-8"))
    items = []
    for d in data:
        f = Path(d["file"])
        ref = Path(d["ref"]) if d.get("ref") else None
        items.append(Item(file=f if f.is_absolute() else base / f, lang=d["lang"],
                          ref=(ref if ref.is_absolute() else base / ref) if ref else None, label=d.get("label"),
                          source=d.get("source"), duration_s=d.get("duration_s"), start=d.get("start"), end=d.get("end")))
    return items


def sidecar_ref(media: Path) -> Path | None:
    """Referência ao lado do áudio: <nome>.ref.txt."""
    p = media.with_name(media.stem + ".ref.txt")
    return p if p.is_file() else None


def _now_iso() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def run_benchmark(items: list[Item], models: list[str], *, device: str = "cpu", compute_type: str = "int8",
                  executor_factory=MeasuredExecutor, keep: bool = False, precheck=None, log=None) -> dict:
    """Roda cada modelo sobre cada arquivo. Um item que falha é registrado e os demais continuam."""
    log = log or (lambda m: print(m, file=sys.stderr))
    cfgs = [transcribe.config(model=m, device=device, compute_type=compute_type) for m in models]
    results = []
    for cfg in cfgs:
        for it in items:
            r: dict = {"model": cfg.model, "device": cfg.device, "compute_type": cfg.compute_type, "file": str(it.file),
                       "label": it.label or it.file.name, "lang": it.lang, "source": it.source, "ok": False}
            ex = executor_factory()
            run_dir = None
            stage = "precheck"
            r["started_at"] = _now_iso()
            try:
                if precheck:
                    precheck(it)
                stage = "hash"
                r["sha256"] = transcribe.file_sha256(it.file)
                stage = "transcribe"
                dur = it.duration_s if it.duration_s is not None else media_duration(it.file)
                r["duration_s"] = round(dur, 3) if dur else None
                log(f"[{cfg.model}] {r['label']} …")
                run_dir, out = watch.run(str(it.file), lang=it.lang, asr=cfg, executor=ex, start=it.start, end=it.end)
                cues = watch.output_cues(run_dir, out)
                r.update(ex.metrics)
                r["timestamps"] = timestamp_quality(cues, dur)
                r["segments"] = len(cues)
                r["rtf"] = round(r["wall_s"] / dur, 3) if dur and r.get("wall_s") else None
                ref = it.ref or sidecar_ref(it.file)
                if ref:
                    r["reference"] = str(ref)
                    r.update({"wer_detail": wer(ref.read_text(encoding="utf-8"), " ".join(c[2] for c in cues))})
                    r["wer"] = round(r["wer_detail"]["wer"], 4)
                r["ok"] = True
            except Exception as e:  # noqa: BLE001 — lote: registra e segue
                r.update(ex.metrics)
                r["error"] = f"{type(e).__name__}: {e}"[:500]
                r["stage"] = stage
                log(f"  falhou: {r['error']}")
            finally:
                r["finished_at"] = _now_iso()
                if run_dir and not keep:
                    watch.cleanup(run_dir)
            results.append(r)
    return {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "host": host_info(),
            "watch_env_names": transcribe.WATCH_ENV, "results": results, "summary": summarize(results),
            "note": "Saída de qualquer modelo é ASR (kind='asr'): o benchmark não valida transcrição nenhuma."}


def host_info() -> dict:
    return {"os": platform.platform(), "machine": platform.machine(), "processor": platform.processor() or None,
            "cpu_count": os.cpu_count(), "python": platform.python_version()}


def summarize(results: list[dict]) -> list[dict]:
    out = []
    for model in dict.fromkeys(r["model"] for r in results):
        rs = [r for r in results if r["model"] == model]
        ok = [r for r in rs if r["ok"]]
        with_ref = [r for r in ok if "wer_detail" in r]
        errs = sum(r["wer_detail"]["substitutions"] + r["wer_detail"]["deletions"] + r["wer_detail"]["insertions"] for r in with_ref)
        words = sum(r["wer_detail"]["ref_words"] for r in with_ref)
        rtfs = [r["rtf"] for r in ok if r.get("rtf") is not None]
        covs = [r["timestamps"]["coverage"] for r in ok if r["timestamps"]["coverage"] is not None]
        peaks = [r.get("peak_tree_bytes") or 0 for r in ok]
        singles = [r.get("peak_single_process_bytes") or 0 for r in ok]
        out.append({
            "model": model, "files": len(rs), "ok": len(ok), "failed": len(rs) - len(ok),
            "wall_s_total": round(sum(r.get("wall_s") or 0 for r in ok), 3),
            "rtf_mean": round(sum(rtfs) / len(rtfs), 3) if rtfs else None,
            "peak_tree_bytes_max": max(peaks) or None if peaks else None,
            "peak_single_process_bytes_max": max(singles) or None if singles else None,
            "wer_pooled": round(errs / words, 4) if words else None, "wer_files": len(with_ref),
            "coverage_mean": round(sum(covs) / len(covs), 4) if covs else None,
            "all_monotonic": all(r["timestamps"]["monotonic"] for r in ok) if ok else None,
        })
    return out


def _mb(b) -> str:
    return f"{b / 1024**2:,.0f}" if b else "—"


def _f(v, fmt="{:.3f}") -> str:
    return fmt.format(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else ("—" if v is None else str(v))


def to_markdown(rep: dict) -> str:
    h = rep["host"]
    lines = [f"# Benchmark de transcrição ({rep['generated_at']})", "",
             f"Máquina: {h['os']} · {h.get('processor') or h['machine']} · {h['cpu_count']} CPUs lógicas · Python {h['python']}", "",
             "## Resumo por modelo", "",
             "| Modelo | Arquivos ok/total | Tempo total (s) | RTF médio | Pico árvore (MB) | Pico 1 processo (MB) | WER agregado | Arquivos c/ ref. | Cobertura média | Tempos monotônicos |",
             "|---|---|---|---|---|---|---|---|---|---|"]
    for s in rep["summary"]:
        lines.append(f"| {s['model']} | {s['ok']}/{s['files']} | {_f(s['wall_s_total'], '{:.1f}')} | {_f(s['rtf_mean'], '{:.2f}')} | "
                     f"{_mb(s['peak_tree_bytes_max'])} | {_mb(s['peak_single_process_bytes_max'])} | {_f(s['wer_pooled'], '{:.1%}')} | "
                     f"{s['wer_files']} | {_f(s['coverage_mean'], '{:.1%}')} | {_f(s['all_monotonic'])} |")
    lines += ["", "## Por arquivo", "",
              "| Modelo | Arquivo | Idioma | Duração (s) | Tempo (s) | RTF | Pico árvore (MB) | Segmentos | WER | Cobertura | Monotônico | Erro |",
              "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in rep["results"]:
        ts = r.get("timestamps") or {}
        lines.append(f"| {r['model']} | {r['label']} | {r['lang']} | {_f(r.get('duration_s'), '{:.1f}')} | {_f(r.get('wall_s'), '{:.1f}')} | "
                     f"{_f(r.get('rtf'), '{:.2f}')} | {_mb(r.get('peak_tree_bytes'))} | {_f(r.get('segments'), '{}')} | "
                     f"{_f(r.get('wer'), '{:.1%}')} | {_f(ts.get('coverage'), '{:.1%}')} | {_f(ts.get('monotonic'))} | "
                     f"{(r.get('error') or '').replace('|', '/')[:80]} |")
    methods = sorted({r.get("memory_method") for r in rep["results"] if r.get("memory_method")})
    lines += ["", f"Memória: {', '.join(methods) or 'não medida'} (amostragem a cada ~0,5 s; 'pico 1 processo' é o pico "
              "registrado pelo sistema para o maior processo da árvore).",
              "RTF = tempo de processamento ÷ duração do áudio (menor é mais rápido). WER só onde há referência confiável.",
              "", f"> {rep['note']}", ""]
    return "\n".join(lines)
