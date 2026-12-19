import { Fragment, type ReactNode } from "react";
import { SECTIONS, SYSTEMS, type Flow, type Section, type System } from "./architecture.data";

/** Texto con `codigo` en linea. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(`[^`]+`)/g).map((part, i) =>
        part.startsWith("`") ? (
          <code
            key={i}
            className="rounded bg-muted px-1 py-0.5 font-mono text-[0.82em] text-foreground break-words"
          >
            {part.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

const TONE: Record<System["tone"], string> = {
  portal: "border-l-sky-500",
  admin: "border-l-violet-500",
  back: "border-l-amber-500",
  db: "border-l-emerald-500",
  ext: "border-l-slate-400",
};

const ACTOR: Record<string, string> = {
  Portal: "bg-sky-50 text-sky-700 border-sky-200",
  Checkout: "bg-sky-50 text-sky-700 border-sky-200",
  Comercio: "bg-sky-50 text-sky-700 border-sky-200",
  Admin: "bg-violet-50 text-violet-700 border-violet-200",
  Back: "bg-amber-50 text-amber-700 border-amber-200",
  Worker: "bg-amber-50 text-amber-700 border-amber-200",
  Base: "bg-emerald-50 text-emerald-700 border-emerald-200",
  BDC: "bg-slate-100 text-slate-700 border-slate-300",
};

function SystemCard({ s }: { s: System }) {
  return (
    <div className={`rounded-lg border border-border border-l-4 ${TONE[s.tone]} bg-card p-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-display text-sm font-medium text-foreground">{s.name}</span>
        <span className="font-mono text-[11px] text-muted-foreground">{s.stack}</span>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{s.role}</p>
    </div>
  );
}

/** Capas: clientes arriba, backend en el medio, la base abajo; externos al costado. */
function Systems() {
  const by = (id: string) => SYSTEMS.find((s) => s.id === id)!;
  const Layer = ({ label, children }: { label: string; children: ReactNode }) => (
    <div>
      <div className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      {children}
    </div>
  );
  const Arrow = () => (
    <div className="flex justify-center py-1 text-muted-foreground" aria-hidden>
      <svg width="12" height="20" viewBox="0 0 12 20" fill="none">
        <path d="M6 0v17M1 12l5 6 5-6" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </div>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
      <div>
        <Layer label="Aplicaciones">
          <div className="grid gap-3 sm:grid-cols-2">
            <SystemCard s={by("portal")} />
            <SystemCard s={by("admin")} />
          </div>
        </Layer>
        <Arrow />
        <Layer label="Integraciones con secretos">
          <SystemCard s={by("back")} />
        </Layer>
        <Arrow />
        <Layer label="Fuente de verdad">
          <SystemCard s={by("db")} />
        </Layer>
      </div>
      <Layer label="Externos">
        <div className="grid gap-3">
          <SystemCard s={by("bdc")} />
          <SystemCard s={by("payway")} />
          <SystemCard s={by("resend")} />
        </div>
      </Layer>
    </div>
  );
}

function FlowCard({ flow }: { flow: Flow }) {
  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <h3 className="font-display text-sm font-medium text-foreground">{flow.title}</h3>
      <p className="mt-1 text-[13px] text-muted-foreground">{flow.summary}</p>
      <ol className="mt-4 space-y-3">
        {flow.steps.map((step, i) => (
          <li key={i} className="grid grid-cols-[auto_1fr] gap-3">
            <div className="flex flex-col items-center">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-[11px] font-medium text-background">
                {i + 1}
              </span>
              {i < flow.steps.length - 1 && <span className="mt-1 w-px flex-1 bg-border" />}
            </div>
            <div className="pb-1">
              <span
                className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium ${ACTOR[step.actor] ?? "bg-muted text-foreground border-border"}`}
              >
                {step.actor}
              </span>
              <p className="mt-1 text-[13px] leading-relaxed text-foreground">
                <Rich text={step.text} />
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Body({ section }: { section: Section }) {
  switch (section.kind) {
    case "systems":
      return <Systems />;
    case "flows":
      return (
        <div className="grid gap-4 xl:grid-cols-2">
          {section.flows.map((f) => (
            <FlowCard key={f.title} flow={f} />
          ))}
        </div>
      );
    case "list":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          {section.items.map((item) => (
            <div key={item.title} className="rounded-lg border border-border bg-card p-4">
              <div className="text-sm font-medium text-foreground">{item.title}</div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                <Rich text={item.text} />
              </p>
            </div>
          ))}
        </div>
      );
    case "table":
      return (
        <>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[560px] text-left text-[13px]">
              <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  {section.head.map((h) => (
                    <th key={h} className="px-4 py-2.5 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {section.rows.map((row, i) => (
                  <tr key={i} className="align-top">
                    {row.map((cell, j) => (
                      <td
                        key={j}
                        className={`px-4 py-2.5 ${j === 0 ? "font-mono text-[12px] text-foreground" : "text-muted-foreground"}`}
                      >
                        <Rich text={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {section.notes && (
            <ul className="mt-3 space-y-1.5 text-[13px] text-muted-foreground">
              {section.notes.map((n) => (
                <li key={n} className="flex gap-2">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />
                  <span>
                    <Rich text={n} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      );
  }
}

/** Documentacion tecnica de la arquitectura: indice fijo y secciones. */
export default function ArchitectureDoc() {
  return (
    <div className="grid gap-8 lg:grid-cols-[180px_1fr]">
      <nav className="hidden lg:block" aria-label="Índice">
        <ul className="sticky top-6 space-y-1 border-l border-border text-[13px]">
          {SECTIONS.map((s, i) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className="-ml-px block border-l border-transparent py-1 pl-3 text-muted-foreground hover:border-foreground hover:text-foreground"
              >
                <span className="mr-1.5 font-mono text-[11px]">
                  {String(i + 1).padStart(2, "0")}
                </span>
                {s.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 space-y-14">
        {SECTIONS.map((s, i) => (
          <section key={s.id} id={s.id} className="scroll-mt-6">
            <div className="mb-5">
              <div className="font-mono text-[11px] text-muted-foreground">
                {String(i + 1).padStart(2, "0")}
              </div>
              <h2 className="font-display text-lg font-medium text-foreground">{s.title}</h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                <Rich text={s.lead} />
              </p>
            </div>
            <Body section={s} />
          </section>
        ))}
      </div>
    </div>
  );
}
