const attendanceModel = require('../models/attendanceModel');

const getAttendance = async (req, res, next) => {
  try {
    const items = await attendanceModel.getAllAttendance();
    res.json(items);
  } catch (err) {
    next(err);
  }
};

const getAttendanceById = async (req, res, next) => {
  try {
    const id = req.params.id;
    const item = await attendanceModel.getAttendanceById(id);
    if (!item) return res.status(404).json({ message: 'Asistencia no encontrada' });
    res.json(item);
  } catch (err) {
    next(err);
  }
};

const getAttendanceByMeeting = async (req, res, next) => {
  try {
    const meetingId = req.params.meetingId;
    const list = await attendanceModel.getAttendanceByMeetingId(meetingId);
    res.json(list);
  } catch (err) {
    next(err);
  }
};

const updateAttendanceBulk = async (req, res, next) => {
  try {
    const meetingId = req.params.meetingId;
    if (!req.previewAttendance && typeof req.body.token !== 'string') {
      throw Object.assign(new Error('Revise la asistencia antes de guardar.'),{status:400});
    }
    const result = await attendanceModel.updateAttendanceBulk(meetingId, req.body.records, req.user.id,
      {application_month:req.body.application_month, reason:req.body.reason, token:req.body.token, preview:Boolean(req.previewAttendance)});
    res.json({ ...result, message: req.previewAttendance ? 'Revisión completada' : 'Asistencia registrada y facturas actualizadas con éxito' });
  } catch (err) {
    next(err);
  }
};

const saveAttendanceRecord = async (req, res, next) => {
  try {
    const labels = {yes:'Asistió', no:'Faltó', late:'Atrasó', justified:'Justificado'};
    const result = await attendanceModel.updateAttendanceBulk(req.params.meetingId, [req.body.record || {}], req.user.id, {
      automatic:true, application_month:req.body.application_month,
      fine_amount:req.body.fine_amount, late_fine_amount:req.body.late_fine_amount,
      reason:`Guardado individual de asistencia: ${labels[req.body.record?.attended] || 'Estado inválido'}`
    });
    res.json({...result,message:'Asistencia y multa guardadas'});
  } catch (err) { next(err); }
};

module.exports = {
  getAttendance,
  getAttendanceById,
  getAttendanceByMeeting,
  updateAttendanceBulk,
  saveAttendanceRecord,
};
