import type { Metadata } from "next";
import { Workshop } from "./workshop";
import "./workshop.css";

export const metadata: Metadata = {
  title: "Private Workshop | Reso",
  description: "Sketch, customize, and export a project in your browser.",
  robots: { index: false, follow: false },
};

export default function WorkshopPage() {
  return <Workshop />;
}
