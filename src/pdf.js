const fs = require("fs/promises");
const { PDFDocument } = require("pdf-lib");
const sharp = require("sharp");

async function imagesToPdf(imageFiles, outputFile) {
  if (!imageFiles.length) {
    throw new Error("No images to write into PDF");
  }

  const pdf = await PDFDocument.create();

  for (const imageFile of imageFiles) {
    const converted = await sharp(imageFile)
      .rotate()
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer();
    const embedded = await pdf.embedJpg(converted);
    const page = pdf.addPage([embedded.width, embedded.height]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: embedded.width,
      height: embedded.height,
    });
  }

  await fs.writeFile(outputFile, await pdf.save());
}

module.exports = { imagesToPdf };
