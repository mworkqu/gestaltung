// The numbered "what happens next" panel (hub, quote page). Presentational:
// the caller passes the already translated text.
export function NextSteps({
  title,
  steps,
  note,
}: {
  title: string;
  steps: { title: string; text: string }[];
  note?: string;
}) {
  return (
    <aside className="g-card flex flex-col gap-[18px] p-6">
      <h2 className="g-h3">{title}</h2>
      <ol className="flex flex-col gap-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span className="g-num">{i + 1}</span>
            <div className="min-w-0">
              <p className="font-semibold text-navy">{s.title}</p>
              <p className="g-muted">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
      {note && <p className="border-t border-line pt-3.5 text-sm text-steel">{note}</p>}
    </aside>
  );
}
