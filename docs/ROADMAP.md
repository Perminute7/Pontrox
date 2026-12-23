# Pontrox roadmap (updated 23 Dec 2026)

## Working now
- Describe a part (or pick a template), get an editable 3D model checked across every slider position
- Sign-in (Google, email link), saved projects with previews, daily credits
- Views, undo/redo, mm/in, printer picker, STEP / STL / 3MF / OBJ export
- Clarifying questions before generating
- Backup AI models when one is busy; credits charged only after success

## Added in the 23 Dec drop (needs testing)
- Talk it through: chat to settle what you want, then generate from a brief
- Paper-to-Project: photo/PDF of a task, confirm what was read, explain / solve / check answers,
  arithmetic done by the app, "make a 3D model" for drawing tasks

## Next, in this order
1. Test the 23 Dec drop; fix whatever breaks
2. Continue My Design: STEP import, list what is recognised (faces, holes), add features by text
   - Needs a real STEP test first: spikes/replicad/inspect-step.mjs
   - SolidWorks/DWG/Parasolid files: ask users to export STEP
3. Structured feature list (our own editable history), export as FreeCAD / SolidWorks macro
4. Three-view drawings (PDF/SVG/DXF), DXF import, drawing-to-3D
5. More templates (gear, hinge, snap box, phone stand)
6. Real wall-thickness and overhang analysis; fit checks between mating parts
7. Assemblies and component lists (milling-machine mode)

## Launch checklist (needed before real users)
- Real domain, then Google branding verification so sign-in shows "Pontrox"
- Terms of use and privacy policy pages (also needed for Google). South Africa's POPIA applies to personal data: check what it requires
- Free host that allows long AI calls (strong model can take 60-120 s); body size limits for uploads
- Sandbox for AI-written code (iframe with no network); remove the wildcard redirect in Supabase
- Credits tied to payments (a provider that works in South Africa, e.g. Paystack or PayFast); email service for sign-in links
- Rate limits in the database (not memory); error monitoring; Supabase backups; feedback button
- Check Google's free-tier data terms before promising privacy; plan for paid AI usage

## Ideas parking lot
- Photo/sketch to 3D with a reference measurement; KaTeX maths display and graphs in Paper-to-Project
- Design library and community designs; sharing links, comments, team workspaces
- Learning centre and guided tutorials; beginner / engineering / pro modes
- Public API; slicer and printer integration; manufacturing providers; FEA later (with strong warnings)