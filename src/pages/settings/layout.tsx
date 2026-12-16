import type { ReactNode } from "react";

/** The building blocks every Settings section uses: a titled group and a label/value row. */
export type Save = (p: any) => void;

export function Group({ id, title, description, children }: { id?: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6">
      <h2 className="text-[0.95rem] text-white">{title}</h2>
      {description && <p className="mt-1 text-[0.8rem] text-mute">{description}</p>}
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}
export const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center gap-6 border-b border-line pb-3 text-[0.88rem]"><span className="w-40 shrink-0 text-mute">{label}</span><div className="min-w-0 flex-1">{children}</div></div>
);
