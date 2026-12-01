"use client";

import { useState } from "react";

import { IntakeDoor, type DoorOutcome } from "@/components/intake/intake-door";
import { DEFAULT_QUOTE_RULE } from "@/lib/studio/request-summary";

export function IntakeFixture() {
  const [outcome, setOutcome] = useState<DoorOutcome | null>(null);
  return (
    <>
      <IntakeDoor destination="Test provider" onDone={setOutcome} printRule={DEFAULT_QUOTE_RULE} makeStart={{ cnc: 400, laser: 300 }} />
      {outcome && (
        <pre data-testid="intake-outcome" className="tile overflow-x-auto p-4 text-xs" dir="ltr">
          {JSON.stringify(outcome)}
        </pre>
      )}
    </>
  );
}
