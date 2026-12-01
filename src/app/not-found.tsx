import Link from "next/link";
export default function NotFound() {
  return (
    <div className="page">
      <h1>Página não encontrada</h1>
      <p>Esse endereço não existe no app. Volte ao <Link href="/">Painel</Link> para escolher uma lição.</p>
    </div>
  );
}
