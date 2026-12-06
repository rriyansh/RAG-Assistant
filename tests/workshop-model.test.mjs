// From the repository root: node --test tests/workshop-model.test.mjs (Node 22.18+).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  draftHistory, exportHTML, freshProject, parseProject, projectGuide, projectStyle, updateDraft,
} from "../frontend/lib/workshop-model.ts";

test("v2 project appearance and reordered content round trip; v1 projects get default appearance", () => {
  const project = freshProject("portfolio");
  project.appearance = { density: "spacious", corners: "square", heading: "large", artwork: "circle" };
  project.sections.reverse();
  const imported = parseProject(JSON.parse(JSON.stringify({ version: 2, project })));
  assert.deepEqual(projectStyle(imported), projectStyle(project));
  assert.equal(imported.sections[0].title, "About me");
  for (const [key, value] of Object.entries(projectStyle(project))) {
    assert.ok(exportHTML(imported).includes(`${key}: ${value}`));
  }
  assert.match(projectGuide(imported), /Artwork shape: circle/);
  assert.equal(parseProject({ version: 1, project: { template: "portfolio" } }).appearance.density, "comfortable");
  assert.throws(() => parseProject({ version: 99, project }));
});

test("HTML output escapes imported text and does not treat unchecked style values as CSS", () => {
  const imported = parseProject({ version: 2, project: {
    template: "blank", title: '</title><script>alert("oops")</script>', accent: 'red; } @import "bad";',
    appearance: { density: "__proto__", corners: "constructor", heading: "toString", artwork: "bad" },
    sections: [{ title: "<img>", body: "&more" }],
  } });
  const html = exportHTML(imported);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("@import"));
  assert.match(html, /&lt;img&gt;/);
  assert.match(html, /&amp;more/);
  assert.match(html, /default-src 'none'/);
});

test("history groups edits, undoes/redoes, drops branched redo, and bounds rapid repeated edits", () => {
  let state = draftHistory(freshProject("blank"));
  const title = (value, group) => { state = updateDraft(state, {
    type: "edit", change: project => ({ ...project, title: value }), group,
  }); };
  title("a", 1);
  title("ab", 1);
  assert.equal(state.past.length, 1);
  state = updateDraft(state, { type: "undo" });
  assert.equal(state.project.title, "Your next idea.");
  state = updateDraft(state, { type: "redo" });
  assert.equal(state.project.title, "ab");
  state = updateDraft(state, { type: "undo" });
  title("branch", 2);
  assert.equal(state.future.length, 0);
  for (let i = 0; i < 60; i++) title(String(i));
  assert.equal(state.past.length, 32);
  state = updateDraft(state, { type: "replace", project: freshProject("agent") });
  assert.equal(state.past.length + state.future.length, 0);
});
