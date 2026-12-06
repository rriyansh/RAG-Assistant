import type { Metadata } from "next";
import DeviceDesk from "./device-desk";
import "./device.css";

export const metadata: Metadata = {
  title: "Device Desk · Reso Agent",
  description: "Review explicitly selected local files without uploading them.",
  robots: { index: false, follow: false },
};

export default function DevicePage() {
  return <DeviceDesk />;
}
