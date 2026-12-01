import type { Metadata } from "next";
import { LabPage } from "../../components/LabPage";
import { parseCatalogFilter } from "../../content/lifecycle";
export const metadata: Metadata = { title: "Alemão" };
export default async function Alemao({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <LabPage discipline="german" filter={parseCatalogFilter((await searchParams).status)} />;
}
