# Mis Finanzas

App web personal de finanzas (PWA). Funciona sin servidor: **todos los datos se guardan solo en el dispositivo** (IndexedDB) y nunca se envían a ningún lado.

- Registro rápido de gastos, ingresos P2P con tasa neta, bolsillos por quincena
- Presupuesto con semáforo, alertas de transporte y compras por impulso
- Deudas y préstamos, revisión semanal, PIN, respaldo cifrado (AES-GCM) y exportación a CSV
- Importación de extractos PDF de Nequi (se leen en el navegador)

## Desarrollo

```bash
npm install
npm run dev      # http://localhost:5173
npm test
npm run build
```

Cada push a `main` se publica en GitHub Pages.
