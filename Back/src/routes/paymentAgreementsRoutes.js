const express = require('express');
const router = express.Router();
const { authorize } = require('../middlewares/auth');
router.use(authorize(['board', 'treasurer']));
const controller = require('../controllers/paymentAgreementsController');
const historicalDebtors = require('../models/historicalDebtorsModel');
router.get('/debtors', async (req, res, next) => {
    try { res.json(await historicalDebtors.getDebtors()); } catch (error) { next(error); }
});
router.post('/historical', async (req, res, next) => {
    try { res.status(201).json(await historicalDebtors.createHistoricalDebt(req.body, req.user.id)); }
    catch (error) { next(error); }
});

const { generateDebtReceiptPdf } = require('../controllers/pdfController');

router.get('/', controller.getAllAgreements);
router.get('/user/:userId', controller.getAgreementsByUserId);
router.post('/', controller.createAgreement);
router.put('/:id/status', controller.updateAgreementStatus);
router.post('/:id/payment', controller.addDebtPayment);
router.delete('/payment/:paymentId', controller.voidDebtPayment);
router.get('/:id/payments', controller.getDebtPayments);
router.post('/process-month', controller.processMonthInstallments);
router.get('/receipt', generateDebtReceiptPdf);

module.exports = router;
