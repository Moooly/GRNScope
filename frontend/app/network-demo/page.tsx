import { notFound } from "next/navigation";
import NetworkDemo from "./NetworkDemo";

export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <NetworkDemo />;
}
