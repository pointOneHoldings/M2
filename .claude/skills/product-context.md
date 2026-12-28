# Product context

Shared brief for the `verify` and `makes-sense` skills. Update it when the
product changes. If the repo and this file disagree, the repo wins.

## 1. What this is

An online store for custom metal parts: upload a CAD file, see an instant
price, order. A reader measures the file for laser cutting and the store prices
it. Parts it can't price go to a custom quote.

- **Built (2026-12-28):** the CAD reader contract, database tables, file storage,
  accounts, a bare admin page and a placeholder home page. See
  `docs/architecture.md`.
- **No screens yet:** upload, configurator, 3D viewer, custom quotes, shop
  settings, cart, checkout, orders. The pricing engine and the reader itself are
  not built either; without a reader the store uses sample measurements.
- **Files in:** DXF and STEP. **Parts:** flat, bent, tube (round, square,
  rectangular), or unsupported.

## 2. Who the user is

Our own target segment is not decided. This is who buys from similar stores.

- **Small and large manufacturers:** 95% of SendCutSend's business, per an undated
  trade magazine profile (about 2023; orders or revenue not said).
- **Hobbyists and makers:** where that store started. Many are new to CAD.
- **Student teams** (robotics, race cars): plates, gussets, brackets.
- **Fab shops:** upload whole kits of parts (one vendor's claim).

What we know about them:

- **Tools** (few data points): Fusion 360, SolidWorks, Illustrator, CorelDraw.
  Low-confidence guess: engineers send STEP; hobbyists send DXF and need help.
- **Check before paying** (one team's guide): units, thickness, material,
  quantity, each bend's angle and up/down direction.
- **Like** (small samples): speed, price, an easy quote, good support.
- **Lose trust over** (single complaints): a price on a part that can't be bent
  (reported by Jiga, a rival vendor), quotes stuck for weeks, high one-off
  prices, size changing on upload.
- **Common file mistakes:** wrong units (Fusion defaults to centimeters), open
  shapes, duplicate lines, text not outlined, missing bend lines, several parts
  in one file, loose inner pieces, tiny holes, short flanges, cuts near bends.

## 3. What a real user expects

Tester checklist, inferred from section 2. Test only what is built.

1. Overall size in inches right after upload, with an easy inch/mm switch.
2. A warning when size or units look wrong. Never a silent guess.
3. A preview showing every hole and bend, with angle and direction.
4. Errors that say what is wrong, where, and how to fix it.
5. No instant price on a part that can't be made.
6. Price updates with material, thickness and quantity.
   Lead time and shipping show before paying.
7. The price does not change after ordering.
8. A custom quote says why, when a reply will come, and keeps the file.

## 4. The bar

From vendor pages on 2026-12-28, some biased. No files were uploaded to test.

|                                | SendCutSend                    | OSH Cut                                | Fabworks             | Xometry                     |
| ------------------------------ | ------------------------------ | -------------------------------------- | -------------------- | --------------------------- |
| Files                          | DXF, DWG, AI, EPS, STEP        | DXF, SVG, AI, STEP, IGES, SLDPRT, more | DXF, STEP            | DXF, STEP, SLDPRT, IPT, SAT |
| Bending                        | yes                            | yes                                    | yes                  | yes, needs 3D file          |
| Tube                           | not taking new orders          | cut and bent                           | cut only, STEP only  | cut and bent                |
| Checks before paying           | some; deeper check after order | yes, with collisions                   | yes, with collisions | tube yes, sheet unconfirmed |
| Preview                        | 2D, 3D, flatten                | bend simulation                        | 3D bend simulation   | unconfirmed                 |
| Usual lead time, business days | 2–4, bending adds 1–2          | ~3                                     | 1–3, tube 2–7        | 3 for sheet cutting         |

- **Normal now:** price in seconds; 3D preview of the bent part; STEP unfolded
  automatically; warnings on the part before paying; only options that work for
  the chosen material and thickness; live price by quantity; no or low minimum;
  lead time in the quote; tapping, hardware and powder coat in the same quote.
- **Openings (thin evidence: a few posts and reviews):** problems found only
  after ordering; no reply time given for parts that can't be priced (Protolabs
  and eMachineShop give about 24 hours); unit and bend direction mistakes; price
  shock on one-offs, so show what drives the price; few good tube options.

## 5. Domain rules

**Set by the contract.** Full text: `contracts/cad-reader/README.md`.

- A readable file never returns an error. If it can't be cut, it is
  `unsupported` with a blocking warning, and goes to a custom quote.
- Never guess quietly: warn, and block if the part could be underpriced.
- For unsupported parts, flat size, thickness, area, cut length, cut starts and
  tube are null, never zero, so nothing is priced by accident.
- Units: customer's choice, then the file's, then inches with a warning. Output
  is always inches.
- The reader reports geometry only. Size limits, smallest holes, bend tooling
  and materials are store settings.
- A DXF gives no thickness. Its bend angle is null unless the file has it, and
  the customer picks the angle and direction.
- The store waits 60 seconds; the reader stops by 50. Files up to 50 MB.
- File names are untrusted. No redirects. No scripts or file text in the SVG.
- Only a new optional field is fine without a new `contractVersion`.

**Set by the store.** Full text: `docs/architecture.md`.

- A saved quote never changes, even when rates do.
- Our costs and margin never reach the browser.
- Shipping addresses are US only for now.

**From research.** Good practice, not yet owner decisions.

- Show units and where they came from. Confirm if missing or conflicting. A
  DXF's unit setting is only a hint; an inch/mm mix-up is 25.4 times off.
- Price is material + machine time + setup. Cut length and cut starts (pierces)
  count separately. Pricing by area alone, or one rate for all thicknesses, can
  underprice (inferred). On small orders, bend setup is a big share.
- Count duplicate lines once and flag them. An open outline gets no instant
  price. Never drop text, blocks or curves silently.
- Several parts or bodies in one file: split them or send to a custom quote.
- Judge holes, bridges and flanges against the chosen thickness and store limits.
- A bent part's flat size depends on the shop's tooling, so say what it assumes
  and price with the shop's own tooling.
- Tube is priced by length of stock plus waste, not sheet area (inferred).

## 6. Not decided (ask the owner, never treat a guess as fact)

- One shop's own store, or software for many shops? If software, the closest
  rivals look like Tempus Tools ToolBox and DigiFabster.
- Which customers first? Own machines or outsourced? Which regions?
- Real materials, rates, limits, tolerances and lead times? The starter catalog
  is made up.
- Who answers custom quotes, and how fast?
- Product name ("M2" is a working title)? Desktop only? Dark mode? PR base
  branch? Ticket tracker?

## 7. Sources

Checked 2026-12-28. One vendor's numbers are examples, not universal limits. Gaps:
no Reddit or YouTube, some sites blocked, Xometry read from search extracts.

- **Users:** [d2pmagazine](http://www.d2pmagazine.com/?p=19774), [The Hustle](https://thehustle.co/originals/is-this-man-the-future-of-us-manufacturing), [student teams](https://sendcutsend.com/stem-sponsorships/), [OSH Cut on kits](https://www.oshcut.com/articles/on-demand-sheet-metal), [student team guide](https://www.github.com/input-inc/OpenSaint/wiki/Laser-Cutting-of-Parts), [forum on tools](https://festoolownersgroup.com/threads/sendcutsend-vs-oshcut-any-experiences.72432)
- **Trust:** [SendCutSend reviews](https://www.trustpilot.com/review/sendcutsend.com), [Xometry reviews](https://www.trustpilot.com/review/xometry.com), [Jiga, a rival: unbendable part priced](https://jiga.io/articles/oshcut-vs-sendcutsend-differences/), [size changed](https://forums.autodesk.com/t5/fusion-design-validate-document/export-dxf-file-size-changes-when-uploaded-to-send-cut-send/td-p/11252470), [bend lines missed](https://discourse.shapr3d.com/t/dxf-files-to-sendcutsend/20057), [price shock](https://forum.ih8mud.com/threads/any-online-alternatives-to-sendcutsend.1375112/)
- **File mistakes:** [Fusion units](https://sendcutsend.com/faq/how-to-change-units-in-fusion-360/), [file checklist](https://sendcutsend.com/faq/do-you-have-a-file-setup-checklist/), [bend lines](https://sendcutsend.com/faq/why-arent-my-bend-lines-showing-up), [failed checks](https://sendcutsend.com/blog/10-common-reasons-your-design-is-failing-sendcutsend-preflight)
- **Competitors:** [SendCutSend](https://sendcutsend.com/), [its preview](https://sendcutsend.com/faq/how-to-use-part-preview-tools/), [its custom quotes](https://sendcutsend.com/faq/how-to-get-a-custom-quote/), [its tube page](https://sendcutsend.com/services/tube-cutting/), [its lead times](https://sendcutsend.com/sendcutsend-processing-times/), [OSH Cut](https://www.oshcut.com/services/online-dfm-ordering), [Fabworks](https://www.fabworks.com/), [its bending](https://www.fabworks.com/services/bending), [Xometry](https://www.xometry.com/capabilities/sheet-cutting/), [Protolabs](https://www.protolabs.com/help-center/sheet-metal-quoting-and-dfm/), [eMachineShop](https://www.emachineshop.com/faq/), [ToolBox](https://www.tempustools.com/), [DigiFabster](https://digifabster.com/industry/sheet-metal-manufacturers/)
- **How it works:** [price parts](https://www.astonprecision.com/laser-cutting-estimator), [holes and thickness](https://sendcutsend.com/blog/basic-tolerances-and-cut-feature-relationships/), [bending](https://sendcutsend.com/guidelines/bending/), [tube](https://sendcutsend.com/guidelines/tube-cutting/), [3D files](https://sendcutsend.com/guidelines/3d-files), [DXF units](https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-A85E8E67-27CD-4C59-BE61-4DC9FADBE74A.htm), [DXF block units](https://ezdxf.readthedocs.io/en/stable/concepts/units.html)
