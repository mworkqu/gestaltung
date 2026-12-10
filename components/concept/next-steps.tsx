// A numbered "what happens next" (the redesign rule wherever the client has to
// wait). Plain markup, no hooks: used by server pages and client forms alike.

export function NextSteps({ title, steps, testId }: { title: string; steps: string[]; testId?: string }) {
  return (
    <div className="g-card flex flex-col gap-4 p-6" data-testid={testId}>
      <h2 className="g-h3">{title}</h2>
      <ol className="flex flex-col gap-3">
        {steps.map((s, i) => (
          <li key={i} className="flex items-start gap-3">
            <span className="g-num" aria-hidden>
              {i + 1}
            </span>
            <span className="pt-1 text-navy">{s}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
