# vikalpa — design

## World
No world of its own. A card is a guest in someone else's chat thread, so it wears the host's clothes: colours, fonts, radii and shadows come from the MCP Apps host style variables (`--color-*`, `--font-*`, `--border-radius-*`), mapped once in `src/view/tokens.css`. Fallbacks follow T3 Code's dark neutral look and a light twin under `prefers-color-scheme` / `data-theme`.

## Rules
- Mode: Operate. Scanability over expression.
- One surface: the card itself is the frame's background. No card inside the card; sections are separated by space and a hairline, not boxes.
- Options are full-width rows with the whole row clickable, a visible radio or checkbox, and the label first. The recommended option carries a small "Recommended" tag in the info colour, never a side bar.
- Selecting never submits and never advances. Submit is one primary button at the bottom, with a counter of what is still unanswered.
- Primary button: the host's inverse colours. Danger: the host's danger colours.
- Focus: a 2 px ring in `--color-ring-primary`, offset 2 px, on every control.
- Numbers in data use tabular numerals.
- Motion: only the state change after sending (the card settles into its answered state), 200 ms ease-out, off under reduced motion.
- After sending, the card locks and shows what was sent.
