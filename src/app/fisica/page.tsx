import type { Metadata } from "next";
import { LabPage } from "../../components/LabPage";
import { parseCatalogFilter } from "../../content/lifecycle";
export const metadata: Metadata = { title: "Física" };
export default async function Fisica({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <LabPage discipline="physics" filter={parseCatalogFilter((await searchParams).status)} />;
}
