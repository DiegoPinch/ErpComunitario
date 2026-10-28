const express = require('express');
const router = express.Router();
const {
  getMeetings,
  getMeeting,
  createMeeting,
  updateMeeting,
  deleteMeeting
} = require('../controllers/meetingsController');

router.get('/', getMeetings);
router.get('/billing-months', async (req,res,next) => {
  try { res.json(await require('../utils/fineSafety').selectableMonths(require('../config/db'))); }
  catch(e) { next(e); }
});
router.get('/correction-months', async (req,res,next) => {
  try {res.json(await require('../utils/fineSafety').correctionMonths(require('../config/db'),req.query.year));}
  catch(e) {next(e);}
});
const {authorize}=require('../middlewares/auth');
for(const action of ['preview','apply']) router.post(`/:id/correct-month/${action}`,authorize(['board','treasurer']),async(req,res,next)=>{
  try {res.json(await require('../models/meetingMonthModel').correctMeetingMonth(req.params.id,req.body,req.user.id,action==='preview'));}
  catch(e) {next(e);}
});
router.get('/:id', getMeeting);
router.post('/', createMeeting);
router.put('/:id', updateMeeting);
router.delete('/:id', deleteMeeting);

module.exports = router;
