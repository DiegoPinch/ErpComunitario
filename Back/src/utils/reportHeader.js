/** Shared institutional heading for full-size PDF reports (not thermal tickets). */
function drawReportHeader(doc, subtitle) {
    const x = doc.page.margins.left;
    const width = doc.page.width - x - doc.page.margins.right;
    doc.font('Helvetica-Bold').fillColor('#263238').fontSize(14)
        .text('JUNTA ADMINISTRADORA DE AGUA POTABLE', x, doc.page.margins.top + 2, { width, align: 'center' });
    doc.fontSize(12).text('COMUNIDAD CHALUAPAMBA', x, doc.y + 4, { width, align: 'center' });
    const ruleY = doc.y + 10;
    doc.save().strokeColor('#a3aab0').lineWidth(0.6)
        .moveTo(x, ruleY).lineTo(x + width, ruleY).stroke().restore();
    doc.font('Helvetica').fontSize(11).fillColor('#374151')
        .text(subtitle, x, ruleY + 10, { width, align: 'center' });
}

module.exports = { drawReportHeader };
