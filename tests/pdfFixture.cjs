function text(x, y, value, size = 11, font = "F1") {
  const escaped = value.replace(/[\\()]/g, "\\$&");
  return `BT /${font} ${size} Tf ${x} ${y} Td (${escaped}) Tj ET`;
}

function makePdf(pages) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>", "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>",
    "<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /DW 1000 >>"
  ];
  const kids = [];
  for (const { width, height, commands } of pages) {
    const page = objects.length + 1;
    const contents = commands.join("\n") + "\n";
    kids.push(`${page} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${page + 1} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(contents)} >>\nstream\n${contents}endstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f \n"];
  objects.forEach((object, index) => {
    offsets.push(`${String(Buffer.byteLength(pdf)).padStart(10, "0")} 00000 n \n`);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  return Buffer.from(`${pdf}xref\n0 ${offsets.length}\n${offsets.join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

function fixture() {
  const columnLines = [
    "Alpha combines visible words on line one.",
    "Bravo continues selection across this line.",
    "Charlie leaves the third line available.",
    "Delta ends the reading sample on line four."
  ];
  return makePdf([
    {
      width: 560, height: 520,
      commands: [
        text(170, 470, "A two-column reading sample", 16),
        ...columnLines.flatMap((line, index) => [
          text(90, 420 - 17 * index, line),
          text(340, 418 - 17 * index, `Neighbor column content number ${index + 1}.`),
          text(18, 412 - 17 * index, `Side ${index + 1}`, 9)
        ])
      ]
    },
    {
      width: 560, height: 315,
      commands: [
        text(60, 265, "Presentation slide", 26),
        text(70, 203, "Formula sample", 17),
        text(72, 158, "x", 16, "F2"), text(79, 166, "2", 9), text(78, 154, "i", 9), text(87, 158, " + y", 16, "F2"),
        text(355, 159, "Separate text box", 16)
      ]
    }
  ]);
}

function translationFixture() {
  const cjkText = (y, value) => `BT /F3 14 Tf 90 ${y} Td <${Buffer.from(value, "utf16le").swap16().toString("hex")}> Tj ET`;
  return makePdf([{
    width: 560, height: 520,
    commands: [
      cjkText(420, "1维的数组"),
      cjkText(403, "求取最大值"),
      text(90, 386, "Find the maximum value.", 14),
      text(90, 369, "Bonjour tout le monde.", 14)
    ]
  }]);
}

module.exports = { fixture, translationFixture };
