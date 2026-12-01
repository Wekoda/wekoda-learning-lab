import type { Metadata } from "next";
import { db } from "../../lib/data";
import { getSettings } from "../../db/progress";
import { SettingsForm } from "../../components/SettingsForm";
export const metadata: Metadata = { title: "Ajustes" };

export default function Ajustes() {
  return (
    <div className="page settings-page">
      <div className="page-head">
        <div>
          <h1>Ajustes</h1>
          <p>Metas e ritmo das revisões. Tudo fica salvo só neste computador.</p>
        </div>
      </div>
      <SettingsForm initial={getSettings(db())} />
    </div>
  );
}
