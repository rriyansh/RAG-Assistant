export type Template = "portfolio" | "agent" | "blank";
export type Font = "sans" | "serif" | "mono";
export type Layout = "center" | "split";
export type Section = { id: string; title: string; body: string };
export type Project = {
  template: Template; title: string; eyebrow: string; description: string; action: string;
  font: Font; accent: string; surface: "light" | "dark"; layout: Layout; sections: Section[];
};
export type Reference = { id: string; name: string; excerpt: string; url?: string };

export const templates: Record<Template, Project> = {
  portfolio: {
    template: "portfolio", title: "Make good things.", eyebrow: "Independent designer & builder",
    description: "I design thoughtful digital experiences, from first sketches to finished products.",
    action: "Explore my work", font: "sans", accent: "#a88af8", surface: "dark", layout: "split",
    sections: [
      { id: "work", title: "Selected work", body: "Show two or three projects. Explain the problem, your role, and what changed." },
      { id: "about", title: "About me", body: "Share the kinds of problems you like to solve and how you work with teams." },
    ],
  },
  agent: {
    template: "agent", title: "Find what your team knows.", eyebrow: "Company knowledge assistant",
    description: "Ask a question about approved company documents and see the sources behind the answer.",
    action: "View sources", font: "sans", accent: "#8cb5f8", surface: "dark", layout: "center",
    sections: [
      { id: "sources", title: "Approved sources", body: "List your knowledge owners, allowed document types, and review schedule." },
      { id: "guardrails", title: "Answer guidelines", body: "Cite approved sources. Say when the answer is unknown. Don’t expose restricted or personal information." },
      { id: "launch", title: "Launch checklist", body: "Set up company sign-in, role-based access, an approved model provider, and an offboarding process before using real company data." },
    ],
  },
  blank: {
    template: "blank", title: "Your next idea.", eyebrow: "Project concept", description: "Give visitors a clear reason to stay.",
    action: "Learn more", font: "sans", accent: "#9f97ff", surface: "light", layout: "center",
    sections: [{ id: "overview", title: "Overview", body: "Introduce what you’re making and who it is for." }],
  },
};

export const fonts: Record<Font, string> = {
  sans: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "Courier New", monospace',
};

export function freshProject(template: Template): Project {
  const project = templates[template];
  return { ...project, sections: project.sections.map(section => ({ ...section })) };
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
    * { box-sizing: border-box }
    body { margin: 0; color: ${dark ? "#f5f2f9" : "#252035"}; background: ${dark ? "#181421" : "#fbf8ff"}; font-family: ${font}; line-height: 1.55 }
    main { width: min(1100px, calc(100% - 40px)); margin: auto; padding: clamp(32px, 8vw, 106px) 0 }
    .hero[data-layout="split"] { display:grid; grid-template-columns: 3fr 2fr; gap: 24px; align-items: center }
    .mock-art { min-height: 160px; aspect-ratio: 1; border: 1px solid ${accent}; border-radius: 34% 58% 45% 55%; background: radial-gradient(circle at 25% 20%, ${accent}, transparent 66%); opacity: .7 }
    @media(max-width:600px) { .hero[data-layout="split"] { grid-template-columns: 1fr } .mock-art { aspect-ratio: 2.1 } }
    .hero { text-align: ${layout}; padding: clamp(28px, 7vw, 74px); border: 1px solid ${accent}; border-radius: 24px }
    .eyebrow { font-size: .8rem; text-transform: uppercase; letter-spacing: .13em; font-weight: 700 }
    h1 { margin: .15em 0; font-size: clamp(2.4rem, 8vw, 6rem); line-height: 1.05; overflow-wrap: anywhere }
    p { white-space: pre-wrap; overflow-wrap: anywhere }
    .action { display: inline-block; margin-top: 12px; border: 2px solid ${accent}; color: inherit; padding: 8px 15px; border-radius: 10px; font-weight: 650 }
    .cards { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,215px),1fr)); gap: 15px; margin-top: 20px }
    .card { border: 1px solid ${dark ? "#51495e" : "#c7bccf"}; padding: 20px; border-radius: 15px; overflow-wrap: anywhere }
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
  const data = (input as { project?: unknown }).project;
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
  if (Array.isArray(p.sections)) {
    project.sections = p.sections.slice(0, 8).filter(item => item && typeof item === "object").map((item, i) => ({
      id: `import-${i}`, title: read(item.title, 80), body: read(item.body, 450),
    }));
  }
  return project;
}
