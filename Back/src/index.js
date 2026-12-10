// Punto de entrada principal
require('./config/loadEnv');
const app = require('./app');
const db = require('./config/db');
const { isProductionConfigured } = require('./config/dbConfig');

const PORT = process.env.PORT || 3000;

db.ensureDbEnvSchema('pruebas')
  .then(async () => {
    console.log('Conexión y estructura contable (Pruebas) verificadas');

    if (isProductionConfigured(process.env)) {
      try {
        await db.ensureDbEnvSchema('produccion');
        console.log('Conexión y estructura contable (Producción) verificadas');
      } catch (prodError) {
        console.warn('Advertencia al verificar BDD Producción al arranque:', prodError.message);
      }
    }

    app.listen(PORT, () => {
      console.log(`Servidor escuchando en puerto ${PORT}`);
    });
  })
  .catch((error) => {
    console.error('No se pudo iniciar el backend:', error.message);
    process.exit(1);
  });
