import type { Metadata } from "next";
import { LabPage } from "../../components/LabPage";
export const metadata: Metadata = { title: "Alemão" };
export default function Alemao() { return <LabPage discipline="german" />; }
