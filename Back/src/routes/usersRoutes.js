const express = require('express');
const router = express.Router();
const {
  getUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser
} = require('../controllers/usersController');

// Estas rutas reciben la autenticación JWT global de app.js.
router.get('/', getUsers);
const lifecycle=require('../models/userLifecycleModel');
const {authorize}=require('../middlewares/auth');
router.get('/retired',async(req,res,next)=>{try{res.json(await lifecycle.retiredUsers());}catch(e){next(e);}});
router.get('/:id/lifecycle',async(req,res,next)=>{try{res.json(await lifecycle.getLifecycle(req.params.id));}catch(e){next(e);}});
for(const action of ['withdraw','rejoin']) for(const phase of ['preview','apply']) {
  router.post(`/:id/${action}/${phase}`,authorize(['board','treasurer']),async(req,res,next)=>{
    try{res.json(await lifecycle.transition(req.params.id,action,req.body,req.user.id,phase==='preview'));}catch(e){next(e);}
  });
}
router.get('/:id', getUser);
router.post('/', createUser);
router.put('/:id', updateUser);
router.delete('/:id', deleteUser);

module.exports = router;
