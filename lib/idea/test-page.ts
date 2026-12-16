// Test helper only: a minimal page that passes checkIdeaHtml. Never import from app code.
import { REQUIRED_IDS, THREE_BASE } from "./check";

const EN = "A small box with a lid and a light that turns on when someone comes near the door, so the visitor always knows the way in. ";
const AR = "صندوق صغير بغطاء وضوء يضيء عندما يقترب أحد من الباب، ليعرف الزائر الطريق دائماً. ";

export function validPage(over: { extraBody?: string; extraScript?: string; head?: string; pad?: boolean } = {}): string {
  const sections = REQUIRED_IDS.map((id) => `<section id="${id}"><h2>${id}</h2><p>${EN}</p><p>${AR}</p></section>`).join("\n");
  const pad = over.pad === false ? "" : `<p>${(EN + AR).repeat(120)}</p>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Concept</title>
<script type="importmap">{"imports":{"three":"${THREE_BASE}build/three.module.js"}}</script>
${over.head ?? ""}
</head>
<body>
<div id="app" dir="rtl"></div>
<canvas id="c"></canvas>
${sections}
${pad}
${over.extraBody ?? ""}
<script type="module">
import * as THREE from "three";
const r = new THREE.WebGLRenderer();
${over.extraScript ?? ""}
</script>
</body>
</html>`;
}
