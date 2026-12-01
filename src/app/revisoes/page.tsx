import type { Metadata } from "next";
import { ReviewSession } from "../../components/ReviewSession";
import { reviewQueue } from "../actions";
export const metadata: Metadata = { title: "Revisões" };

export default async function Revisoes() {
  const queue = await reviewQueue();
  return (
    <div className="page review-page">
      <div className="page-head">
        <div>
          <h1>Revisões</h1>
          <p>{queue.length ? `${queue.length} ${queue.length === 1 ? "cartão vence" : "cartões vencem"} agora. Tente lembrar antes de mostrar a resposta.` : "Tudo em dia."}</p>
        </div>
      </div>
      <ReviewSession initial={queue} />
    </div>
  );
}
