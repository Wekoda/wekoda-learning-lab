import type { Metadata } from "next";
import { LabPage } from "../../components/LabPage";
export const metadata: Metadata = { title: "Física" };
export default function Fisica() { return <LabPage discipline="physics" />; }
