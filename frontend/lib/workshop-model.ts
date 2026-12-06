export type Template = "portfolio" | "agent" | "blank";
export type Font = "sans" | "serif" | "mono";
export type Layout = "center" | "split";
export const appearance = {
  density: { compact: ["1rem", ".65rem"], comfortable: ["1.5rem", "1rem"], spacious: ["2.2rem", "1.4rem"] },
  corners: { square: "0px", soft: "16px", round: "30px" },
  heading: { small: "1.85rem", standard: "2.4rem", large: "2.85rem" },
  artwork: { glow: "34% 58% 45% 55%", circle: "50%", tile: "10%" },
} as const;
export type Appearance = { [K in keyof typeof appearance]: keyof typeof appearance[K] };
const baseAppearance: Appearance = { density: "comfortable", corners: "soft", heading: "standard", artwork: "glow" };

export type Section = { id: string; title: string; body: string };
export type Project = {
  template: Template; title: string; eyebrow: string; description: string; action: string;
  font: Font; accent: string; surface: "light" | "dark"; layout: Layout; appearance: Appearance; sections: Section[];
};
export type Reference = { id: string; name: string; excerpt: string; url?: string };

export const templates: Record<Template, Project> = {
  portfolio: {
    template: "portfolio", title: "Make good things.", eyebrow: "Independent designer & builder",
    description: "I design thoughtful digital experiences, from first sketches to finished products.",
    action: "Explore my work", font: "sans", accent: "#a88af8", surface: "dark", layout: "split",
    appearance: baseAppearance, sections: [
      { id: "work", title: "Selected work", body: "Show two or three projects. Explain the problem, your role, and what changed." },
      { id: "about", title: "About me", body: "Share the kinds of problems you like to solve and how you work with teams." },
    ],
  },
  agent: {
    template: "agent", title: "Find what your team knows.", eyebrow: "Company knowledge assistant",
    description: "Ask a question about approved company documents and see the sources behind the answer.",
    action: "View sources", font: "sans", accent: "#8cb5f8", surface: "dark", layout: "center",
    appearance: baseAppearance, sections: [
      { id: "sources", title: "Approved sources", body: "List your knowledge owners, allowed document types, and review schedule." },
      { id: "guardrails", title: "Answer guidelines", body: "Cite approved sources. Say when the answer is unknown. Don’t expose restricted or personal information." },
      { id: "launch", title: "Launch checklist", body: "Set up company sign-in, role-based access, an approved model provider, and an offboarding process before using real company data." },
    ],
  },
  blank: {
    template: "blank", title: "Your next idea.", eyebrow: "Project concept", description: "Give visitors a clear reason to stay.",
    action: "Learn more", font: "sans", accent: "#9f97ff", surface: "light", layout: "center",
    appearance: baseAppearance, sections: [{ id: "overview", title: "Overview", body: "Introduce what you’re making and who it is for." }],
  },
};

export const fonts: Record<Font, string> = {
  sans: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "Courier New", monospace',
};

export function freshProject(template: Template): Project {
  const project = templates[template];
  return { ...project, appearance: { ...project.appearance }, sections: project.sections.map(section => ({ ...section })) };
}

export function projectStyle(project: Project) {
  const settings = project.appearance;
  const [padding, gap] = appearance.density[settings.density];
  return {
    "--project-padding": padding, "--project-gap": gap,
    "--project-radius": appearance.corners[settings.corners],
    "--project-heading": appearance.heading[settings.heading],
    "--project-art-radius": appearance.artwork[settings.artwork],
  };
}

export type DraftHistory = { past: Project[]; project: Project; future: Project[]; group?: number };
type HistoryAction =
  | { type: "edit"; change: (project: Project) => Project; group?: number }
  | { type: "replace"; project: Project }
  | { type: "undo" | "redo" };
const historyLimit = 32;
export function draftHistory(project: Project): DraftHistory { return { past: [], project, future: [] }; }
export function updateDraft(state: DraftHistory, action: HistoryAction): DraftHistory {
  if (action.type === "replace") return draftHistory(action.project);
  if (action.type === "edit") {
    const project = action.change(state.project);
    if (project === state.project) return state;
    return {
      past: action.group !== undefined && action.group === state.group ? state.past : [...state.past, state.project].slice(-historyLimit),
      project, future: [], group: action.group,
    };
  }
  if (action.type === "undo") {
    const project = state.past[state.past.length - 1];
    return project ? { past: state.past.slice(0, -1), project, future: [state.project, ...state.future] } : state;
  }
  const [project, ...future] = state.future;
  return project ? { past: [...state.past, state.project], project, future } : state;
}

const escape = (text: string) => text.replace(/[&<>"']/g, character =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character] ?? character));

export function exportHTML(project: Project): string {
  const dark = project.surface === "dark";
  const layout = project.layout === "center" ? "center" : "left";
  const accent = /^#[0-9a-f]{6}$/i.test(project.accent) ? project.accent : "#a88af8";
  const font = fonts[project.font] ?? fonts.sans;
  const sections = project.sections.map(section => `      <article class="card"><h2>${escape(section.title)}</h2><p>${escape(section.body)}</p></article>`).join("\n");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>${escape(project.title)}</title>
  <style>
    :root { ${Object.entries(projectStyle(project)).map(([name, value]) => `${name}: ${value}`).join("; ")} }
    * { box-sizing: border-box }
    body { margin: 0; color: ${dark ? "#f5f2f9" : "#252035"}; background: ${dark ? "#181421" : "#fbf8ff"}; font-family: ${font}; line-height: 1.55 }
    main { width: min(1100px, calc(100% - 40px)); margin: auto; padding: clamp(32px, 8vw, 106px) 0 }
    .hero[data-layout="split"] { display:grid; grid-template-columns: 3fr 2fr; gap: 24px; align-items: center }
    .mock-art { min-height: 160px; aspect-ratio: 1; border: 1px solid ${accent}; border-radius: var(--project-art-radius); background: radial-gradient(circle at 25% 20%, ${accent}, transparent 66%); opacity: .7 }
    @media(max-width:600px) { .hero[data-layout="split"] { grid-template-columns: 1fr } .mock-art { aspect-ratio: 2.1 } }
    .hero { text-align: ${layout}; padding: calc(var(--project-padding) + 2vw); border: 1px solid ${accent}; border-radius: var(--project-radius) }
    .eyebrow { font-size: .8rem; text-transform: uppercase; letter-spacing: .13em; font-weight: 700 }
    h1 { margin: .15em 0; font-size: clamp(var(--project-heading), calc(var(--project-heading) + 2vw), 6rem); line-height: 1.05; overflow-wrap: anywhere }
    p { white-space: pre-wrap; overflow-wrap: anywhere }
    .action { display: inline-block; margin-top: 12px; border: 2px solid ${accent}; color: inherit; padding: 8px 15px; border-radius: min(var(--project-radius),10px); font-weight: 650 }
    .cards { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,215px),1fr)); gap: var(--project-gap); margin-top: var(--project-gap) }
    .card { border: 1px solid ${dark ? "#51495e" : "#c7bccf"}; padding: var(--project-padding); border-radius: var(--project-radius); overflow-wrap: anywhere }
    h2 { margin: 0; font-size: 1.2rem }
  </style>
</head>
<body>
  <main>
    <header class="hero" data-layout="${layout === "left" ? "split" : "center"}">
      <div>
      <p class="eyebrow">${escape(project.eyebrow)}</p>
      <h1>${escape(project.title)}</h1>
      <p>${escape(project.description)}</p>
      ${project.action.trim() && project.sections.length ? `<a class="action" href="#sections">${escape(project.action)}</a>` : ""}
      </div>
      ${layout === "left" ? '<div class="mock-art" aria-hidden="true"></div>' : ""}
    </header>
    <section class="cards" id="sections" aria-label="Sections">
${sections}
    </section>
  </main>
</body>
</html>
`;
}

export function projectGuide(project: Project): string {
  const agent = project.template === "agent";
  return `# ${project.title || "Untitled project"}

## Brief
${project.description}

## Design
- Typeface: ${project.font}
- Layout: ${project.layout}
- Theme: ${project.surface}
- Accent: ${project.accent}
- Spacing: ${project.appearance.density}
- Corners: ${project.appearance.corners}
- Heading: ${project.appearance.heading}
- Artwork shape: ${project.appearance.artwork}

## Content
${project.sections.map(({ title, body }) => `### ${title}\n${body}`).join("\n\n")}

## Before publishing
- Replace placeholder copy and check your links.
- Check the page on a narrow screen and navigate with the keyboard.
- Confirm you have permission to publish any related content or images.
${agent ? "- This is a design and assistant brief, not a deployed AI agent.\n- Define private source access, citation behavior, approved processing, testing and retention before deploying.\n- Verify that an answer never crosses company or role boundaries.\n" : ""}
`;
}

export function parseProject(input: unknown): Project {
  if (!input || typeof input !== "object") throw Error("Choose a valid Workshop project.");
  const envelope = input as { project?: unknown; version?: unknown };
  if (envelope.version !== undefined && envelope.version !== 1 && envelope.version !== 2) {
    throw Error("This Workshop project version isn’t supported.");
  }
  const data = envelope.project;
  if (!data || typeof data !== "object") throw Error("Project contents are missing.");
  const p = data as Record<string, unknown>;
  if (p.template !== "portfolio" && p.template !== "agent" && p.template !== "blank") throw Error("Unrecognized starting point.");
  const project = freshProject(p.template);
  const read = (value: unknown, max: number) => typeof value === "string" ? value.slice(0, max) : "";
  project.title = read(p.title, 110);
  project.eyebrow = read(p.eyebrow, 90);
  project.description = read(p.description, 550);
  project.action = read(p.action, 55);
  if (p.font === "sans" || p.font === "serif" || p.font === "mono") project.font = p.font;
  if (p.surface === "light" || p.surface === "dark") project.surface = p.surface;
  if (p.layout === "center" || p.layout === "split") project.layout = p.layout;
  if (typeof p.accent === "string" && /^#[0-9a-f]{6}$/i.test(p.accent)) project.accent = p.accent;
  if (p.appearance && typeof p.appearance === "object") {
    const settings = p.appearance as Record<string, unknown>;
    function readAppearance<K extends keyof Appearance>(key: K): Appearance[K] {
      const value = settings[key];
      return typeof value === "string" && Object.prototype.hasOwnProperty.call(appearance[key], value)
        ? value as Appearance[K] : baseAppearance[key];
    }
    project.appearance = { density: readAppearance("density"), corners: readAppearance("corners"),
      heading: readAppearance("heading"), artwork: readAppearance("artwork") };
  }
  if (Array.isArray(p.sections)) {
    project.sections = p.sections.slice(0, 8).filter(item => item && typeof item === "object").map((item, i) => ({
      id: `import-${i}`, title: read(item.title, 80), body: read(item.body, 450),
    }));
  }
  return project;
}
