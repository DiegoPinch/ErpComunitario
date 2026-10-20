const {getCollectionQuote} = require('../models/collectionQuoteModel');
const {getCollectionReceipt,getUserCollections} = require('../models/collectionReceiptsModel');
const {renderCollectionReceipt} = require('../utils/collectionReceiptPdf');

const quote = async (req,res,next) => {
  try {res.json(await getCollectionQuote(req.body));} catch(error) {next(error);}
};
const history = async (req,res,next) => {
  try {res.json(await getUserCollections(req.params.userId));} catch(error) {next(error);}
};
const receipt = async (req,res,next) => {
  try {
    const data = await getCollectionReceipt(req.params.collectionId);
    // Preparar el archivo completo antes de enviar cabeceras: nunca entregar medio PDF.
    const pdf = await renderCollectionReceipt(data);
    res.setHeader('Content-Type','application/pdf');
    res.setHeader('Content-Disposition',`inline; filename="cobro_${data.collection_id}_completo.pdf"`);
    res.setHeader('Cache-Control','no-store');
    res.send(pdf);
  } catch(error) {next(error);}
};
module.exports = {quote,history,receipt};
