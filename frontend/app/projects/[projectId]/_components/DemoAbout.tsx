import Link from "next/link";
import { DEMO_DATASETS } from "../_lib/demo";

/** A small tag. Help describes the data and links to the other demo. */
export default function DemoAbout({ id }: { id: string | undefined }) {
  const dataset = DEMO_DATASETS.find(item => item.id === id) ?? DEMO_DATASETS[0];
  return (
    <Link href={dataset.help} prefetch={false} title={`${dataset.about}. About this demo`} className="inline-flex min-h-6 items-center rounded-full bg-slate-200/60 px-2.5 text-xs font-semibold text-slate-600 hover:bg-brand-soft hover:text-brand max-sm:min-h-11">
      Demo<span className="sr-only">: about these data</span>
    </Link>
  );
}
