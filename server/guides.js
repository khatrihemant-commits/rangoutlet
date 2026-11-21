// Editorial copy is separate from catalogue facts. Never infer a specific item's fibre or fit.
module.exports = [
  {
    slug: "choosing-a-saree",
    title: "Choosing a saree",
    label: "Fabric & drape",
    intro:
      "Start with the look you want, then read the details that determine how the saree will wear.",
    type: (t) => t.endsWith("Sarees"),
    sections: [
      [
        "Start with the drape",
        "For a first comparison, open one cotton saree and one silk saree. Look at how the folds sit in each gallery. Do the pleats look crisp or fluid? These cues can be more useful than judging a fabric by colour alone.",
      ],
      [
        "Read past the title",
        "Check the description for fibre, blend and dimensions. A name such as “silk saree” is not a substitute for the composition of that particular piece. Enlarge the photos of the border and pallu to see where the pattern falls.",
      ],
      [
        "Check what comes with it",
        "Look for an included blouse piece and whether it is stitched or unstitched. If you need a blouse made, allow time for that separately from delivery. Ask about any missing measurement before ordering.",
      ],
    ],
  },
  {
    slug: "fit-and-stitching",
    title: "A guide to fit & stitching",
    label: "Size notebook",
    intro:
      "A kurti, a ready-to-wear suit and an unstitched set call for different checks before checkout.",
    type: (t) => /Kurtis|Salwar/.test(t),
    sections: [
      [
        "Identify the format",
        "Ready-to-wear means you are choosing a finished garment. Unstitched sets contain fabric for tailoring; semi-stitched pieces still need finishing. Read the listing rather than relying on the styled photograph.",
      ],
      [
        "Measure a piece you already wear",
        "Lay a similar garment flat without stretching it. Measure across the chest, shoulder to shoulder, and from shoulder to hem. Note whether a listing gives flat widths or full circumferences before comparing numbers.",
      ],
      [
        "Choose the actual option",
        "Check the colour and size together in the variant selector. “Free Size” is a label, not a guarantee of fit. For dress material, ask for fabric lengths and widths; for a finished piece, ask for garment measurements. Include the SKU in your message.",
      ],
    ],
  },
  {
    slug: "styling-accessories",
    title: "The finishing details",
    label: "Styling notes",
    intro:
      "Use one detail from your outfit to choose a wrap, a piece of jewelry or a bag.",
    type: (t) =>
      /Earrings|Necklaces|Clutch|Handbags|Sling Bags|Dupattas/.test(t),
    sections: [
      [
        "Borrow one colour",
        "Pick a secondary colour from the border of a saree or the print on a kurti. Repeating it in a dupatta or clutch can connect two pieces without making the whole outfit match.",
      ],
      [
        "Decide where the eye should go",
        "With a detailed neckline, try earrings as the focal point. With a plain neckline, compare a necklace against the shape of the opening. Check dimensions in the listing; a close-up alone can make a small piece look large.",
      ],
      [
        "Think about how you will use it",
        "For a clutch, compare its interior measurements with what you plan to carry. For a wrap, check its length and width against a scarf you own. Look for closure, lining and care details instead of assuming them from the image.",
      ],
    ],
  },
  ...require("./field-guides"),
];
