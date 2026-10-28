const router=require('express').Router();
const model=require('../models/advancesModel');
const {authorize}=require('../middlewares/auth');
router.use(authorize(['board','treasurer']));
router.use((req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
const handle=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
router.get('/users',handle(async(req,res)=>res.json(await model.listUsers())));
router.get('/user/:id',handle(async(req,res)=>res.json(await model.account(req.params.id))));
router.post('/quote',handle(async(req,res)=>res.json(await model.quote(req.body))));
router.post('/',handle(async(req,res)=>res.json(await model.post(req.body,req.user.id))));
router.post('/:id/void',handle(async(req,res)=>res.json(await model.voidEntry(req.params.id,req.user.id,req.body.reason))));
router.get('/:id/receipt',handle(async(req,res)=>{
  const e=await model.receipt(req.params.id);
  const pdf=await require('../utils/advanceReceiptPdf').renderAdvanceReceipt(e);
  res.type('application/pdf').set('Content-Disposition',`inline; filename="anticipo_${e.entry_id}.pdf"`).send(pdf);
}));
module.exports=router;
