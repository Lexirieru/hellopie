# Network and token marks for the top-up picker

Official files only: the brand's own website, brand kit, or official GitHub org. No third-party logo sites. Every file is byte-for-byte the official file (nothing redrawn, recoloured, or edited). Collected 29 Nov 2026. Shown at 16–20 px in a light or dark dropdown, so a mark on its own coloured shape was preferred.

Aspect = width / height of the SVG viewBox.

## Chains (`chains/`)

| File | Brand | What it is | Aspect | Source page | Direct file URL | Date | Brand-use note |
|---|---|---|---|---|---|---|---|
| `base.svg` | Base | "The Square", blue (`fill: blue`, i.e. `#0000FF`), rounded square. viewBox `0 0 1280 1280` | 1.00 | https://brand.base.org/core-identifiers (Download brand assets) and https://github.com/base/brand-kit | https://brand.base.org/base-brand.zip → `1_Base Brand Assets/The Square/Base_square_blue.svg` (identical SHA-256 to https://raw.githubusercontent.com/base/brand-kit/main/logo/TheSquare/Digital/Base_square_blue.svg) | 29 Nov 2026 | Guide: "Use the blue in-product icon for consistent visibility in both light and dark modes." Keep the 5% radius; no gradients, borders or drop shadows; never replace the drawn icon with the 🟦 glyph in product UI. Pure blue is darker than most dark-mode surfaces' text, so check contrast on the dark dropdown. |
| `arbitrum.svg` | Arbitrum | Full-colour icon (navy `#05163D` hexagon, light-blue `#9DCCED` border, `#12AAFF` and white ribbon A). Reads on light and dark. viewBox `0 0 59 68` (has `width="59" height="68"`) | 0.87 | https://arbitrum.io/brand-kit ("Arbitrum Icon Dos", full colour) | https://arbitrum.io/arb_logo_color.svg | 29 Nov 2026 | Kit: use the full-colour icon whenever possible on a background with sufficient contrast; don't rotate the hexagon, fill the notch, outline, remove fill or add effects; don't use colours other than the listed ones. Kit minimum size for the icon is 24 px, larger than our 16–20 px. The kit zip (https://arbitrum.io/brandkit/downloads/1225_Arbitrum_Logomark_all.zip) sits behind a Cloudflare bot challenge, so the icon was taken from the file the brand-kit page itself shows. This is the generic Arbitrum icon; the kit has no separate "Arbitrum One" mark. Uses an internal `clip-path="url(#clip0_4574_4641)"` only. |
| `polygon.svg` | Polygon | Round avatar: purple (`#670DE5`) circle with white Polygon mark ("primary dark"). Reads on light and dark. viewBox `0 0 320 320` | 1.00 | https://polygon.technology/brand-guidelines (DOWNLOAD LOGO KIT) | https://drive.google.com/uc?export=download&id=1Vt-FjZ-wlqAGnfCtXKtKNDwqWeftKAZ- (`Polygon Logo Repository/Round/SVG/polygon-round-primary-dark.svg` in https://drive.google.com/drive/folders/1uMM-V7xo8X7DEKsutcJgf5L7ucDtInrQ) | 29 Nov 2026 | Guide: icons only in the core palette (purple, black or white); don't alter colours, stretch, rotate, add gradients, effects, strokes, or put the logo in a container or frame (use the kit's own Round/Square files instead of wrapping the bare icon). |
| `bnb.svg` | BNB Chain | Symbol (logomark), yellow `#F0B90B`, no background. Reads on dark; on white the yellow is low contrast. viewBox `0 0 96 96` (has `width="96" height="96"`) | 1.00 | https://www.bnbchain.org/en/brand-guidelines | https://www.bnbchain.org/images/brand-guidelines/svg/BNB%20Chain_Symbol_Yellow.svg | 29 Nov 2026 | Guide: logomark alone only as an icon; minimum 15 px wide; use the yellow logo wherever possible, mono only where yellow is low contrast (black: `BNB%20Chain_Symbol_Black.svg`, white: `..._White.svg`, same folder). **Projects may use the logo only to identify that they build on or are powered by BNB Chain; must not imply endorsement or sponsorship; "should seek approval from BNB Chain before using the logo"** (send the proposed use). |
| (`optimism.svg`, not saved) | Optimism (OP Mainnet) | "OP Mainnet" symbol: red `#FF0421` rounded square with white glyph | — | https://optimism.io/brand | Only inside the brand-kit zip `/files/5a7eaedf4e0c96529342e556b52cb05da12d9f23.zip` on optimism.io | 29 Nov 2026 | **Not saved.** The page gates its downloads behind "Terms & Conditions: Before you continue, please read and agree to the Terms of Service and Optimism Community Agreement." Accepting terms needs a human. Guide: the OP Mainnet symbol is the one to use "only when referring to the Optimism blockchain"; the round OP token icon is "only for avatars and tokens". The OP token icon on GitHub (https://raw.githubusercontent.com/ethereum-optimism/ethereum-optimism.github.io/master/optimism.svg) was checked but not used, because the guide reserves it for the token, not the chain. |

## Tokens (`tokens/`)

| File | Brand | What it is | Aspect | Source page | Direct file URL | Date | Brand-use note |
|---|---|---|---|---|---|---|---|
| `usdc.svg` | USDC (Circle) | USDC Token Logo: blue `#0B53BF` circle, white $ and arcs. Reads on light and dark. viewBox `0 0 96 96` (has `width="96" height="96"`) | 1.00 | https://www.circle.com/pressroom#brandkit ("Download USDC logos"); guide at https://brand.circle.com/document/457518 | https://6778953.fs1.hubspotusercontent-na1.net/hubfs/6778953/Pressroom/brandkit/logo-downloads/usdc.zip → `Token Logo/USDC Token.svg` | 29 Nov 2026 | Guide: don't knock out the symbol, outline, distort, recolour, add gradients or shadows; don't combine the Token Logo with the wordmark (show "USDC" as plain text beside it, not as a lockup). Circle Brand Use Policy: https://6778953.fs1.hubspotusercontent-na1.net/hubfs/6778953/CircleBrandUsePolicy.pdf |

## Not found / not saved

- **EURC:** no official EURC mark is collected yet. Save Circle's official file as `tokens/eurc.svg`, with its source in the table above, before EURC is offered in the picker.
- **Optimism:** the OP Mainnet symbol is only in the terms-gated kit zip (see table). A human needs to agree to the terms on https://optimism.io/brand and download it, then save `OP Mainnet` symbol as `chains/optimism.svg`.

## Weak spots for a 16–20 px picker

- **BNB:** yellow on white is low contrast; the guide allows the black symbol there.
- **Base:** pure blue on a near-black dropdown is dim but is what the guide recommends for both modes.
- **Arbitrum:** kit minimum is 24 px; the viewBox is not square (0.87), so centre it in a square slot.

## Checks done

- Downloaded with curl into a scratch folder, one folder per brand; zips listed, then only the needed SVG extracted; nothing executed.
- `file` reports every saved file as an SVG image (not HTML). No `<script>`, no event handlers, no `<image>`/`<use>`/`<foreignObject>`, no `href`, no external `url(...)`; the only `url()` is Arbitrum's internal clip path.
- Each file rendered with macOS Quick Look and shows the right brand.
