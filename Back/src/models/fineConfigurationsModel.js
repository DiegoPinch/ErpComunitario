const pool = require('../config/db');
const {fineAmount} = require('../utils/attendanceFines');

const getAllConfigs = async () => {
    const [rows] = await pool.query('SELECT * FROM fine_configurations ORDER BY name ASC');
    return rows;
};

const getConfigById = async (id) => {
    const [rows] = await pool.query('SELECT * FROM fine_configurations WHERE config_id = ?', [id]);
    return rows[0];
};

const createConfig = async (configData) => {
    const { name, fine_type, default_amount, description } = configData;
    const [result] = await pool.query(
        'INSERT INTO fine_configurations (name, fine_type, default_amount, description, late_amount) VALUES (?, ?, ?, ?, ?)',
        [name, fine_type || 'session', fineAmount(default_amount), description || null, fineAmount(configData.late_amount ?? 1,'La tarifa por atraso')]
    );
    return result.insertId;
};

const updateConfig = async (id, configData) => {
    const { name, fine_type, default_amount, description } = configData;
    const [result] = await pool.query(
        'UPDATE fine_configurations SET name = ?, fine_type = ?, default_amount = ?, description = ?, late_amount = COALESCE(?,late_amount) WHERE config_id = ?',
        [name, fine_type || 'session', fineAmount(default_amount), description || null,
          configData.late_amount === undefined ? null : fineAmount(configData.late_amount,'La tarifa por atraso'), id]
    );
    return result.affectedRows;
};

module.exports = {
    getAllConfigs,
    getConfigById,
    createConfig,
    updateConfig
};
