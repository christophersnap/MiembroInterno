import express from 'express';
import { createServer as createViteServer } from 'vite';
import Database from 'better-sqlite3';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import { getElSalvadorDateString, getElSalvadorIsoTimestamp } from './src/utils/dateUtils';
import { registerEmergenciasRoutes } from './server/emergenciasProxy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;

app.use(express.json());

// Setup Database
const db = new Database('cruzverde.db');

// Configuración SMTP efectiva (obtenida de la tabla configuracion en la base de datos o fallback .env)
export function getMailConfig() {
  let dbConfig: Record<string, string> = {};
  try {
    const rows = db.prepare("SELECT clave, valor FROM configuracion WHERE clave LIKE 'smtp_%'").all() as { clave: string, valor: string }[];
    rows.forEach(r => { dbConfig[r.clave] = r.valor; });
  } catch (e) {}

  const host = dbConfig['smtp_host'] || process.env.SMTP_HOST || 'smtp.hostinger.com';
  const defaultPort = (host.includes('hostinger') || host.includes('titan')) ? '465' : '587';
  const port = parseInt(dbConfig['smtp_port'] || process.env.SMTP_PORT || defaultPort, 10);
  const secure = dbConfig['smtp_secure'] !== undefined
    ? (dbConfig['smtp_secure'] === 'true')
    : (process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465);
  const user = dbConfig['smtp_user'] || process.env.SMTP_USER || 'notificaciones@cruzverdesv.org';
  const pass = dbConfig['smtp_pass'] || process.env.SMTP_PASS || '';
  const from = dbConfig['smtp_from'] || process.env.SMTP_FROM || `Cruz Verde Salvadoreña (No Responder) <${user}>`;
  const replyTo = dbConfig['smtp_reply_to'] || process.env.SMTP_REPLY_TO || 'noreply@cruzverdesv.org';

  return { host, port, secure, user, pass, from, replyTo };
}

// Transporter para SMTP (Hostinger / Microsoft 365 / Hotmail / etc.)
function getMailTransporter(customConfig?: any) {
  const config = customConfig || getMailConfig();
  if (!config.pass) {
    return null;
  }

  const transportOpts: any = {
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass
    },
    tls: {
      rejectUnauthorized: false
    }
  };

  // Compatibilidad específica para Microsoft 365, Hotmail, Outlook (STARTTLS)
  if ((config.host.includes('office365') || config.host.includes('outlook') || config.host.includes('hotmail') || config.host.includes('live')) && config.port === 587) {
    transportOpts.requireTLS = true;
  }

  return nodemailer.createTransport(transportOpts);
}

// Initialize DB schema
db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    role TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS seccionales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT,
    direccion TEXT,
    telefono1 TEXT,
    telefono2 TEXT,
    director TEXT,
    subdirector TEXT,
    estado TEXT DEFAULT 'Activa',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS socorristas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    carnet TEXT UNIQUE,
    primer_nombre TEXT,
    segundo_nombre TEXT,
    primer_apellido TEXT,
    segundo_apellido TEXT,
    fecha_nacimiento TEXT,
    telefono TEXT,
    direccion TEXT,
    seccional_id INTEGER,
    sexo TEXT,
    fecha_ingreso TEXT,
    foto_url TEXT,
    estado TEXT DEFAULT 'Activo',
    cargo_institucional TEXT,
    cargo_administrativo TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (seccional_id) REFERENCES seccionales(id)
  );

  CREATE TABLE IF NOT EXISTS cursos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT,
    descripcion TEXT,
    duracion TEXT,
    vigencia_meses INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS socorrista_cursos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    socorrista_id INTEGER,
    curso_id INTEGER,
    anio INTEGER,
    fecha_certificacion TEXT,
    fecha_vencimiento TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (socorrista_id) REFERENCES socorristas(id),
    FOREIGN KEY (curso_id) REFERENCES cursos(id)
  );

  CREATE TABLE IF NOT EXISTS historial_carnet (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    socorrista_id INTEGER,
    carnet_anterior TEXT,
    carnet_nuevo TEXT,
    motivo TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (socorrista_id) REFERENCES socorristas(id)
  );

  CREATE TABLE IF NOT EXISTS configuracion (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clave TEXT UNIQUE,
    valor TEXT
  );

  CREATE TABLE IF NOT EXISTS archivos (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    descripcion TEXT,
    categoria TEXT DEFAULT 'General',
    nombre_archivo TEXT NOT NULL,
    url_archivo TEXT NOT NULL,
    tipo_archivo TEXT,
    extension TEXT,
    tamano_bytes INTEGER DEFAULT 0,
    tamano_legible TEXT,
    subido_por_id TEXT,
    subido_por_nombre TEXT,
    seccional_id INTEGER,
    descargas_count INTEGER DEFAULT 0,
    activo INTEGER DEFAULT 1,
    enlace_externo TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS anuncios (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    contenido TEXT NOT NULL,
    tipo TEXT DEFAULT 'info',
    prioridad INTEGER DEFAULT 1,
    mostrar_cuadro_dashboard INTEGER DEFAULT 1,
    mostrar_ticker_dashboard INTEGER DEFAULT 1,
    activo INTEGER DEFAULT 1,
    fecha_expiracion TEXT,
    enlace_url TEXT,
    enlace_texto TEXT DEFAULT 'Más información',
    imagen_url TEXT,
    archivo_nombre TEXT,
    archivo_url TEXT,
    archivo_tamano TEXT,
    audiencia TEXT DEFAULT '{"mode":"todos","accountTypes":[],"roles":[],"userIds":[]}',
    autor_id TEXT,
    autor_nombre TEXT,
    vistas_count INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS formularios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    titulo TEXT NOT NULL,
    descripcion TEXT,
    categoria TEXT DEFAULT 'General',
    requiere_autenticacion INTEGER DEFAULT 0,
    activo INTEGER DEFAULT 1,
    campos TEXT NOT NULL DEFAULT '[]',
    creado_por TEXT,
    creado_por_nombre TEXT DEFAULT 'Cruz Verde Salvadoreña',
    mensaje_exito TEXT DEFAULT '¡Muchas gracias! Tu respuesta ha sido registrada exitosamente en el sistema.',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS formulario_respuestas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formulario_id INTEGER NOT NULL,
    usuario_id TEXT,
    usuario_nombre TEXT,
    usuario_email TEXT,
    respuestas TEXT NOT NULL DEFAULT '{}',
    ip_origen TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (formulario_id) REFERENCES formularios(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS solicitudes_registro (
    id TEXT PRIMARY KEY,
    auth_user_id TEXT,
    nombre_completo TEXT NOT NULL,
    email TEXT NOT NULL,
    telefono TEXT,
    seccional_id INTEGER,
    seccional_nombre TEXT,
    carnet TEXT,
    tipo_usuario TEXT DEFAULT 'socorrista',
    motivo TEXT,
    estado TEXT DEFAULT 'pendiente',
    fecha_solicitud DATETIME DEFAULT CURRENT_TIMESTAMP,
    fecha_revision DATETIME,
    notas_admin TEXT
  );

  CREATE TABLE IF NOT EXISTS noticias_banner (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    subtitulo TEXT,
    categoria TEXT DEFAULT 'Noticia',
    imagen_url TEXT NOT NULL,
    imagen_banner_url TEXT,
    contenido_html TEXT DEFAULT '',
    videos TEXT DEFAULT '[]',
    archivos_adjuntos TEXT DEFAULT '[]',
    accion_click TEXT DEFAULT 'landing',
    enlace_redireccion TEXT,
    enlace_texto TEXT DEFAULT 'Más información',
    activo INTEGER DEFAULT 1,
    orden INTEGER DEFAULT 0,
    autor_id TEXT,
    autor_nombre TEXT DEFAULT 'Cruz Verde Salvadoreña',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS noticias_countdown (
    id TEXT PRIMARY KEY,
    nombre_evento TEXT NOT NULL,
    etiqueta_superior TEXT DEFAULT 'Próximo Evento',
    subtitulo TEXT,
    fecha_objetivo TEXT NOT NULL,
    texto_finalizado TEXT DEFAULT '¡El evento ha comenzado!',
    mostrar_meses INTEGER DEFAULT 1,
    imagen_url TEXT,
    logo_url TEXT,
    posicion_imagen TEXT DEFAULT 'izquierda',
    posicion_logo TEXT DEFAULT 'izquierda',
    posicion_conteo TEXT DEFAULT 'derecha',
    tipografia TEXT DEFAULT 'jakarta',
    tamano_titulo TEXT DEFAULT 'md',
    color_fondo TEXT DEFAULT '#064e3b',
    color_fondo_secundario TEXT DEFAULT '#0f172a',
    usar_gradiente INTEGER DEFAULT 1,
    color_texto TEXT DEFAULT '#ffffff',
    color_acento TEXT DEFAULT '#34d399',
    color_caja_tiempo TEXT DEFAULT '#022c22',
    color_texto_tiempo TEXT DEFAULT '#ffffff',
    enlace_url TEXT,
    enlace_texto TEXT DEFAULT 'Ver más detalles',
    activo INTEGER DEFAULT 1,
    orden INTEGER DEFAULT 0,
    autor_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS soporte_tickets (
    id TEXT PRIMARY KEY,
    folio TEXT UNIQUE,
    usuario_id TEXT,
    usuario_nombre TEXT NOT NULL,
    usuario_email TEXT,
    seccional_id INTEGER,
    seccional_nombre TEXT,
    motivo TEXT NOT NULL,
    tipo_caso TEXT NOT NULL,
    descripcion TEXT NOT NULL,
    imagenes TEXT DEFAULT '[]',
    ruta_origen TEXT,
    estado TEXT DEFAULT 'Pendiente',
    nota_resolucion TEXT,
    atendido_por_id TEXT,
    atendido_por_nombre TEXT,
    fecha_finalizacion TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

try { db.exec(`ALTER TABLE noticias_banner ADD COLUMN imagen_banner_url TEXT;`); } catch {}
try { db.exec(`ALTER TABLE noticias_banner ADD COLUMN archivos_adjuntos TEXT DEFAULT '[]';`); } catch {}
try { db.exec(`ALTER TABLE noticias_banner ADD COLUMN duracion_horas INTEGER;`); } catch {}
try { db.exec(`ALTER TABLE noticias_banner ADD COLUMN expira_en TEXT;`); } catch {}

try {
  const formCount = db.prepare('SELECT COUNT(*) as c FROM formularios').get() as any;
  if (!formCount || formCount.c === 0) {
    db.prepare(`
      INSERT INTO formularios (slug, titulo, descripcion, categoria, requiere_autenticacion, activo, mensaje_exito, campos)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'inscripcion-curso-primeros-auxilios',
      'Inscripción Oficial - Curso de Primeros Auxilios y Soporte Vital Básico',
      'Formulario oficial de inscripción para socorristas y voluntarios de Cruz Verde Salvadoreña. Por favor complete todos los datos requeridos para validar su participación.',
      'Cursos y Capacitaciones',
      0,
      1,
      '¡Inscripción registrada con éxito! La Coordinación de Capacitaciones de Cruz Verde Salvadoreña se comunicará vía WhatsApp o correo electrónico para confirmar su sede y horario.',
      JSON.stringify([
        { id: "carnet", tipo: "carnet", label: "Número de Carnet Institucional", placeholder: "Ej: CV-1024", required: false, help: "Si ya eres elemento activo de Cruz Verde, ingresa tu número" },
        { id: "nombre", tipo: "nombre", label: "Nombres", placeholder: "Ingresa tus nombres", required: true },
        { id: "apellido", tipo: "apellido", label: "Apellidos", placeholder: "Ingresa tus apellidos", required: true },
        { id: "seccional", tipo: "seccional", label: "Seccional de Pertenencia / Más cercana", required: true },
        { id: "correo", tipo: "email", label: "Correo Electrónico de Contacto", placeholder: "ejemplo@correo.com", required: true },
        { id: "telefono", tipo: "telefono_internacional", label: "Teléfono Móvil (WhatsApp)", placeholder: "7000-0000", required: true, help: "Selecciona el código de país para el formato automático" },
        { id: "tipo_sangre", tipo: "tipo_sangre", label: "Tipo de Sangre", required: false },
        { id: "experiencia", tipo: "textarea", label: "Experiencia Previa o Motivación", placeholder: "Describe brevemente tu interés o capacitaciones anteriores...", required: false }
      ])
    );
  }
} catch (e) {
  // Ignore if error inserting initial form
}

try {
  db.exec("ALTER TABLE anuncios ADD COLUMN imagen_url TEXT");
} catch (e) {
  // Column might already exist
}

try {
  db.exec(`ALTER TABLE anuncios ADD COLUMN audiencia TEXT DEFAULT '{"mode":"todos","accountTypes":[],"roles":[],"userIds":[]}'`);
} catch (e) {
  // Column might already exist
}

try {
  // Insert default config if not exists (incluyendo Migración 19 y SMTP)
  const defaultConfigs = [
    ['verificacion_titulo', 'Verificación de Carnet - Cruz Verde Salvadoreña'],
    ['verificacion_mensaje', 'Este carnet es auténtico y pertenece a un elemento activo de la institución.'],
    ['email_remitente_global', 'notificaciones@cruzverdesv.org'],
    ['email_remitente_nombre_global', 'Cruz Verde Salvadoreña (No Responder)'],
    ['email_remitente_no_reply_mode', 'true'],
    ['email_template_header_color', '#15803d'],
    ['email_template_header_text_color', '#ffffff'],
    ['email_template_footer_color', '#f9fafb'],
    ['email_template_footer_text_color', '#6b7280'],
    ['email_template_font_title', 'Plus Jakarta Sans'],
    ['email_template_font_body', 'Inter'],
    ['email_template_mostrar_logo', 'true'],
    ['email_template_legend', 'Este es un mensaje institucional generado automáticamente por el Sistema de Cruz Verde Salvadoreña desde una casilla no monitoreada. Por favor, no responda a este correo electrónico.'],
    ['email_template_telefono_contacto', '2284-5792 / 7695-7911'],
    ['smtp_host', 'smtp.hostinger.com'],
    ['smtp_port', '465'],
    ['smtp_secure', 'true'],
    ['smtp_user', 'notificaciones@cruzverdesv.org'],
    ['smtp_from', 'Cruz Verde Salvadoreña (No Responder) <notificaciones@cruzverdesv.org>'],
    ['smtp_reply_to', 'noreply@cruzverdesv.org'],
    ['noticias_banner_activo', 'true'],
    ['noticias_banner_intervalo', '6'],
    ['noticias_banner_autoplay', 'true']
  ];
  const insertStmt = db.prepare(`INSERT OR IGNORE INTO configuracion (clave, valor) VALUES (?, ?)`);
  for (const [k, v] of defaultConfigs) {
    insertStmt.run(k, v);
  }
} catch (e) {
  console.error(e);
}
try {
  db.exec("ALTER TABLE socorristas ADD COLUMN cargo_institucional TEXT");
} catch (e) {
  // Column might already exist
}
try {
  db.exec("ALTER TABLE socorristas ADD COLUMN cargo_administrativo TEXT");
} catch (e) {
  // Column might already exist
}
try {
  db.exec("ALTER TABLE socorristas ADD COLUMN dui TEXT");
} catch (e) {
  // Column might already exist
}
try {
  db.exec("ALTER TABLE socorristas ADD COLUMN carnet_generado_url TEXT");
} catch (e) {
  // Column might already exist
}
try {
  db.exec("ALTER TABLE socorristas ADD COLUMN tipo_sangre TEXT");
} catch (e) {
  // Column might already exist
}
try {
  db.exec("ALTER TABLE socorristas ADD COLUMN email TEXT");
} catch (e) {
  // Column might already exist
}
try {
  db.exec("ALTER TABLE socorristas ADD COLUMN segundo_cargo_administrativo TEXT");
} catch (e) {
  // Column might already exist
}

// Seed data if empty
const seccionalesCount = db.prepare('SELECT COUNT(*) as count FROM seccionales').get().count;
if (seccionalesCount === 0) {
  db.exec(`
    INSERT INTO seccionales (nombre, direccion, telefono1, director, subdirector) VALUES 
    ('Santa Tecla', '2a Calle Poniente', '2222-2222', 'Juan Perez', 'Maria Lopez'),
    ('San Salvador', 'Centro de Gobierno', '2333-3333', 'Carlos Ramirez', 'Ana Martinez'),
    ('Soyapango', 'Plaza Mundo', '2444-4444', 'Luis Gomez', 'Carmen Diaz');
    
    INSERT INTO cursos (nombre, descripcion, duracion, vigencia_meses) VALUES 
    ('Primeros Auxilios Básicos', 'Curso introductorio', '40 horas', 24),
    ('Rescate Vehicular', 'Extracción de víctimas', '60 horas', 12),
    ('Rescate Vertical', 'Técnicas con cuerdas', '80 horas', 12);
    
    INSERT INTO socorristas (carnet, primer_nombre, primer_apellido, fecha_nacimiento, telefono, seccional_id, sexo, fecha_ingreso) VALUES 
    ('CVS-0001-JP', 'Juan', 'Perez', '1990-01-01', '7777-7777', 1, 'Masculino', '2020-01-01'),
    ('CVS-0002-ML', 'Maria', 'Lopez', '1992-02-02', '7888-8888', 2, 'Femenino', '2021-02-02'),
    ('CVS-0003-CR', 'Carlos', 'Ramirez', '1985-03-03', '7999-9999', 3, 'Masculino', '2019-03-03');
    
    INSERT INTO socorrista_cursos (socorrista_id, curso_id, anio, fecha_certificacion, fecha_vencimiento) VALUES 
    (1, 1, 2023, '2023-01-01', '2025-01-01'),
    (1, 2, 2023, '2023-06-01', '2024-06-01'),
    (2, 1, 2024, '2024-01-01', '2026-01-01'),
  `);
}

// Limpiar registros semilla de ejemplo de archivos si quedaron precargados
try {
  db.prepare(`
    DELETE FROM archivos
    WHERE id IN ('arc-001', 'arc-002', 'arc-003')
      AND url_archivo LIKE 'https://images.unsplash.com/%'
  `).run();
} catch (e) {
  console.warn('Error limpiando archivos de ejemplo:', e);
}

// Seed anuncios si está vacío
try {
  const anunciosCount = db.prepare('SELECT COUNT(*) as count FROM anuncios').get().count;
  if (anunciosCount === 0) {
    db.prepare(`
      INSERT INTO anuncios (id, titulo, contenido, tipo, prioridad, mostrar_cuadro_dashboard, mostrar_ticker_dashboard, activo, enlace_texto, enlace_url, autor_nombre)
      VALUES 
      ('anu-001', '¡Actualización de Protocolos y Sistema Institucional 2026!', 'Se informa a todo el personal socorrista y voluntario que ya está habilitada la nueva sección de Archivos para descargar manuales, formatos de ambulancia y reglamentos oficiales. Favor consultar la pestaña Archivos en el menú lateral.', 'info', 1, 1, 1, 1, 'Ir a Archivos', '/archivos', 'Comandancia General'),
      ('anu-002', 'Convocatoria: Taller de Reanimación Cardiopulmonar (RCP) y DEA', 'Este sábado se llevará a cabo la jornada de certificación obligatoria para las tripulaciones de ambulancia de guardia. Inscripciones abiertas en la sección de Cursos.', 'evento', 2, 0, 1, 1, 'Ver Cursos', '/cursos', 'Escuela de Capacitación')
    `).run();
  }
} catch (e) {
  console.warn('Error seeding anuncios:', e);
}

// Setup Multer for local uploads (Simulating Google Drive for now)
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({ storage: storage });

async function startServer() {
  // API Routes
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // --- Estado de Configuración SMTP (Microsoft 365 / Hostinger / Hotmail) ---
  app.get('/api/smtp-config-status', (req, res) => {
    const config = getMailConfig();
    const isConfigured = !!config.pass;
    const { host, port, secure, user, from, replyTo } = config;

    let provider = 'Servidor SMTP Personalizado';
    if (host.includes('hostinger')) provider = 'Hostinger Webmail';
    else if (host.includes('titan')) provider = 'Titan Email (Hostinger)';
    else if (host.includes('office365')) provider = 'Microsoft 365 Exchange Online';
    else if (host.includes('outlook') || host.includes('hotmail') || host.includes('live')) provider = 'Hotmail / Outlook Personal';
    else if (host.includes('gmail')) provider = 'Google Workspace / Gmail';
    else if (host.includes('brevo')) provider = 'Brevo Relay';

    res.json({
      configured: isConfigured,
      hasPassword: isConfigured,
      host,
      port: String(port),
      secure,
      user,
      from,
      replyTo,
      provider,
      protocol: secure ? `SSL/TLS Seguro (${port})` : `STARTTLS (${port})`
    });
  });

  // --- Probar Conexión SMTP en Vivo (Verificación con Microsoft 365 / Servidor) ---
  app.post('/api/smtp-test-connection', async (req, res) => {
    try {
      const { host, port, secure, user, pass } = req.body || {};
      let transporter: any;
      if (host && user && pass) {
        transporter = getMailTransporter({
          host,
          port: parseInt(port, 10) || 587,
          secure: secure === true || secure === 'true',
          user,
          pass
        });
      } else {
        transporter = getMailTransporter();
      }

      if (!transporter) {
        return res.status(400).json({
          success: false,
          error: 'No se ha configurado la contraseña SMTP. Para probar la conexión con el servidor (Hostinger / Microsoft), ingresa la contraseña en la configuración.'
        });
      }

      await transporter.verify();
      res.json({
        success: true,
        message: '¡Conexión SMTP exitosa con el servidor de correo!'
      });
    } catch (err: any) {
      let sugerencia = '';
      const msg = err.message || '';
      const reqHost = (req.body && req.body.host) || '';
      if (msg.includes('535') || msg.includes('Authentication unsuccessful') || msg.includes('BadCredentials')) {
        if (reqHost.includes('hostinger') || reqHost.includes('titan')) {
          sugerencia = 'Autenticación fallida con Hostinger: Verifica que el usuario sea el correo completo creado en hPanel de Hostinger (ej. notificaciones@cruzverdesv.org) y que la contraseña sea la correcta.';
        } else {
          sugerencia = 'Error 535 de autenticación: Si usas Microsoft 365, asegúrate de activar "SMTP autenticado" o usa una contraseña de aplicación. En otros servidores, verifica usuario y contraseña.';
        }
      } else if (msg.includes('Tenant') || msg.includes('disabled') || msg.includes('Client was not authenticated')) {
        sugerencia = 'El servidor de correo bloqueó el acceso SMTP AUTH o la cuenta requiere una Contraseña de Aplicación.';
      } else if (msg.includes('ECONNREFUSED') || msg.includes('ETIMEDOUT') || msg.includes('ENOTFOUND')) {
        sugerencia = 'No se pudo establecer conexión con el servidor SMTP. Para Hostinger utiliza host: smtp.hostinger.com con puerto: 465 (SSL) o 587 (TLS).';
      }

      res.status(500).json({
        success: false,
        error: err.message,
        code: err.code,
        sugerencia
      });
    }
  });

  // --- Enviar Correo de Notificación (Aprobación de usuario, solicitudes con PDF adjunto, etc.) ---
  app.post('/api/send-email', async (req, res) => {
    try {
      const { remitente, destinatario, cc, replyTo, asunto, cuerpoHtml, cuerpoTexto, soloTextoPlano, tipo, adjuntos, nombreArchivoPdf } = req.body;
      const countAdjuntos = Array.isArray(adjuntos) ? adjuntos.length : (nombreArchivoPdf ? 1 : 0);
      
      const config = getMailConfig();
      const transporter = getMailTransporter();
      let realSent = false;
      let messageId = null;
      const host = config.host;
      const providerLabel = host.includes('hostinger') 
        ? 'Hostinger' 
        : (host.includes('titan') 
          ? 'Titan' 
          : (host.includes('office365') 
            ? 'Microsoft 365' 
            : (host.includes('outlook') || host.includes('hotmail') || host.includes('live')
              ? 'Hotmail/Outlook'
              : 'SMTP')));

      if (transporter) {
        try {
          const fromAddress = remitente || config.from;
          const replyToAddress = replyTo || config.replyTo;
          const isPlainOnly = soloTextoPlano === true || (!cuerpoHtml && !!cuerpoTexto);
          const plainTextContent = typeof cuerpoTexto === 'string' && cuerpoTexto.trim()
            ? cuerpoTexto
            : String(cuerpoHtml || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

          const mailOptions: any = {
            from: fromAddress,
            to: destinatario,
            replyTo: replyToAddress,
            cc: cc || undefined,
            subject: asunto,
            ...(isPlainOnly
              ? { text: plainTextContent }
              : { html: cuerpoHtml, ...(plainTextContent ? { text: plainTextContent } : {}) })
          };

          if (Array.isArray(adjuntos) && adjuntos.length > 0) {
            mailOptions.attachments = adjuntos.map((att: any) => ({
              filename: att.nombre || att.filename || 'archivo.pdf',
              content: att.contenido || att.content,
              path: att.path || att.url || undefined,
              contentType: att.tipo || att.contentType || undefined
            }));
          }

          const info = await transporter.sendMail(mailOptions);
          realSent = true;
          messageId = info.messageId;
          console.log(`[${providerLabel.toUpperCase()} SMTP SUCCESS] Enviado a: ${destinatario} | Reply-To: ${replyToAddress} | ID: ${info.messageId}`);
        } catch (mailErr: any) {
          let sugerencia = '';
          if (mailErr.message?.includes('535') || mailErr.message?.includes('Authentication unsuccessful') || mailErr.message?.includes('BadCredentials')) {
            sugerencia = 'Error 535 de Microsoft: Si ya activaste "SMTP autenticado", el bloqueo se debe a: 1) "Valores predeterminados de seguridad" (Security Defaults) activos en Entra ID / Azure; 2) La cuenta tiene MFA activo (requiere desactivar MFA en este usuario o usar Contraseña de Aplicación); 3) Demora de replicación de Microsoft (15 a 60 min); 4) Contraseña incorrecta.';
          }
          return res.status(500).json({ 
            success: false, 
            isRealSent: false,
            error: `Error al enviar correo por ${providerLabel}: ${mailErr.message}`,
            code: mailErr.code || 'SMTP_ERROR',
            sugerencia
          });
        }
      } else {
        console.log(`[EMAIL NOTIFICATION] (Modo registro/simulado, configure contraseña SMTP). Tipo: ${tipo || 'general'} | De: ${remitente} | Para: ${destinatario} | Asunto: ${asunto}`);
        if (tipo && (tipo.startsWith('test_') || tipo === 'test')) {
          return res.status(400).json({
            success: false,
            isRealSent: false,
            error: `No se envió el correo a ${destinatario} porque la contraseña SMTP aún no está guardada en el sistema. Para enviar correos reales por Hostinger o tu proveedor, ingresa la contraseña en la configuración de Remitente y SMTP y haz clic en Guardar.`
          });
        }
      }

      res.json({ 
        success: true, 
        message: realSent ? `Correo enviado exitosamente a través de ${providerLabel}` : 'Notificación procesada y registrada en el sistema', 
        isRealSent: realSent,
        messageId,
        detalles: { 
          destinatario, 
          asunto, 
          tipo, 
          tienePdfAdjunto: countAdjuntos > 0,
          nombreArchivoPdf: nombreArchivoPdf || (adjuntos && adjuntos[0]?.nombre),
          timestamp: getElSalvadorIsoTimestamp() 
        } 
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Serve uploaded files
  app.use('/uploads', express.static(uploadDir));

  // --- Subida Genérica de Archivos (PDF, Word, Excel, Imágenes, etc.) ---
  app.post('/api/upload-file', upload.single('archivo'), (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No se envió ningún archivo' });
      }
      const publicUrl = `/uploads/${req.file.filename}`;
      res.json({
        success: true,
        url: publicUrl,
        filename: req.file.originalname,
        size: req.file.size,
        mimetype: req.file.mimetype,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Sistema de Concurrencia y Presencia en Vivo (Usuarios Conectados) ---
  interface ActiveUserSession {
    id: string;
    userId?: string;
    name: string;
    role?: string;
    device?: string;
    lastSeen: number;
    path?: string;
  }
  const activeUsersMap = new Map<string, ActiveUserSession>();

  // Limpieza periódica de sesiones inactivas (> 90 segundos)
  setInterval(() => {
    const now = Date.now();
    for (const [key, session] of activeUsersMap.entries()) {
      if (now - session.lastSeen > 90000) {
        activeUsersMap.delete(key);
      }
    }
  }, 30000);

  app.post('/api/presence/ping', (req, res) => {
    try {
      const { id, userId, name = 'Usuario', role = 'usuario', device, path = '/' } = req.body || {};
      const rawKey = String(userId || id || '').trim();
      const canonicalId = rawKey.includes('::') ? rawKey.split('::')[0].trim() : rawKey;
      const now = Date.now();

      if (canonicalId && !canonicalId.startsWith('dev_') && !canonicalId.startsWith('anon_')) {
        const existing = activeUsersMap.get(canonicalId);
        const mergedDevice = existing?.device && device && existing.device !== device
          ? Array.from(new Set([...existing.device.split(',').map((d) => d.trim()), device])).filter(Boolean).join(', ')
          : (device || existing?.device);
        activeUsersMap.set(canonicalId, {
          id: canonicalId,
          userId: canonicalId,
          name: (name && name !== 'Personal Cruz Verde') ? name : (existing?.name || name),
          role: role || existing?.role || 'usuario',
          device: mergedDevice,
          lastSeen: now,
          path
        });
      }

      const activeThreshold = now - 65000;
      const activeList: ActiveUserSession[] = [];
      for (const session of activeUsersMap.values()) {
        if (session.lastSeen >= activeThreshold) {
          activeList.push(session);
        }
      }

      res.json({
        success: true,
        onlineCount: Math.max(activeList.length, 1),
        activeUsers: activeList.map(u => ({ id: u.id, userId: u.userId, name: u.name, role: u.role, device: u.device, path: u.path }))
      });
    } catch (e: any) {
      res.json({ success: true, onlineCount: 1, activeUsers: [] });
    }
  });

  app.get('/api/presence', (req, res) => {
    try {
      const now = Date.now();
      const activeThreshold = now - 65000;
      const activeList: ActiveUserSession[] = [];
      for (const session of activeUsersMap.values()) {
        if (session.lastSeen >= activeThreshold) {
          activeList.push(session);
        }
      }
      res.json({
        onlineCount: Math.max(activeList.length, 1),
        activeUsers: activeList.map(u => ({ id: u.id, userId: u.userId, name: u.name, role: u.role, device: u.device, path: u.path }))
      });
    } catch (e: any) {
      res.json({ onlineCount: 1, activeUsers: [] });
    }
  });

  // --- Endpoints de Archivos Institucionales ---
  app.get('/api/archivos', (req, res) => {
    try {
      const includeInactive = req.query.all === 'true';
      const query = includeInactive 
        ? 'SELECT * FROM archivos ORDER BY created_at DESC' 
        : 'SELECT * FROM archivos WHERE activo = 1 ORDER BY created_at DESC';
      const rows = db.prepare(query).all();
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/archivos', (req, res) => {
    try {
      const {
        id = `arc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        titulo,
        descripcion = '',
        categoria = 'General',
        nombre_archivo,
        url_archivo,
        tipo_archivo = '',
        extension = '',
        tamano_bytes = 0,
        tamano_legible = '',
        subido_por_id = null,
        subido_por_nombre = 'Administración',
        seccional_id = null,
        enlace_externo = null
      } = req.body;

      if (!titulo || !url_archivo || !nombre_archivo) {
        return res.status(400).json({ error: 'Título, URL y nombre de archivo son obligatorios' });
      }

      const stmt = db.prepare(`
        INSERT INTO archivos (
          id, titulo, descripcion, categoria, nombre_archivo, url_archivo,
          tipo_archivo, extension, tamano_bytes, tamano_legible,
          subido_por_id, subido_por_nombre, seccional_id, enlace_externo, activo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `);
      stmt.run(
        id, titulo, descripcion, categoria, nombre_archivo, url_archivo,
        tipo_archivo, extension, tamano_bytes, tamano_legible,
        subido_por_id, subido_por_nombre, seccional_id, enlace_externo
      );

      const created = db.prepare('SELECT * FROM archivos WHERE id = ?').get(id);
      res.json(created);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/archivos/:id', (req, res) => {
    try {
      db.prepare('DELETE FROM archivos WHERE id = ?').run(req.params.id);
      res.json({ success: true, message: 'Archivo eliminado' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/archivos/:id/descarga', (req, res) => {
    try {
      db.prepare('UPDATE archivos SET descargas_count = COALESCE(descargas_count, 0) + 1 WHERE id = ?').run(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Endpoints de Anuncios y Noticias ---
  const parseAnuncioRow = (row: any) => {
    if (!row) return row;
    let parsedAudiencia = { mode: 'todos', accountTypes: [], roles: [], userIds: [] };
    if (row.audiencia) {
      try {
        parsedAudiencia = typeof row.audiencia === 'string' ? JSON.parse(row.audiencia) : row.audiencia;
      } catch {
        // mantener valor por defecto
      }
    }
    return {
      ...row,
      audiencia: parsedAudiencia,
    };
  };

  app.get('/api/anuncios', (req, res) => {
    try {
      const includeInactive = req.query.all === 'true';
      const query = includeInactive 
        ? 'SELECT * FROM anuncios ORDER BY prioridad ASC, created_at DESC' 
        : 'SELECT * FROM anuncios WHERE activo = 1 ORDER BY prioridad ASC, created_at DESC';
      const rows = db.prepare(query).all().map(parseAnuncioRow);
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/anuncios', (req, res) => {
    try {
      const {
        id = `anu-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        titulo,
        contenido,
        tipo = 'info',
        prioridad = 1,
        mostrar_cuadro_dashboard = 1,
        mostrar_ticker_dashboard = 1,
        activo = 1,
        fecha_expiracion = null,
        enlace_url = null,
        enlace_texto = 'Más información',
        imagen_url = null,
        archivo_nombre = null,
        archivo_url = null,
        archivo_tamano = null,
        audiencia = { mode: 'todos', accountTypes: [], roles: [], userIds: [] },
        autor_id = null,
        autor_nombre = 'Administración'
      } = req.body;

      if (!titulo || !contenido) {
        return res.status(400).json({ error: 'Título y contenido son obligatorios' });
      }

      const serializedAudiencia = typeof audiencia === 'string'
        ? audiencia
        : JSON.stringify(audiencia || { mode: 'todos', accountTypes: [], roles: [], userIds: [] });

      const stmt = db.prepare(`
        INSERT INTO anuncios (
          id, titulo, contenido, tipo, prioridad,
          mostrar_cuadro_dashboard, mostrar_ticker_dashboard, activo,
          fecha_expiracion, enlace_url, enlace_texto, imagen_url,
          archivo_nombre, archivo_url, archivo_tamano, audiencia,
          autor_id, autor_nombre
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(
        id, titulo, contenido, tipo, prioridad,
        mostrar_cuadro_dashboard ? 1 : 0,
        mostrar_ticker_dashboard ? 1 : 0,
        activo ? 1 : 0,
        fecha_expiracion, enlace_url, enlace_texto, imagen_url,
        archivo_nombre, archivo_url, archivo_tamano, serializedAudiencia,
        autor_id, autor_nombre
      );

      const created = db.prepare('SELECT * FROM anuncios WHERE id = ?').get(id);
      res.json(parseAnuncioRow(created));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/anuncios/:id', (req, res) => {
    try {
      const {
        titulo,
        contenido,
        tipo,
        prioridad,
        mostrar_cuadro_dashboard,
        mostrar_ticker_dashboard,
        activo,
        fecha_expiracion,
        enlace_url,
        enlace_texto,
        imagen_url,
        archivo_nombre,
        archivo_url,
        archivo_tamano,
        audiencia
      } = req.body;

      const current = db.prepare('SELECT * FROM anuncios WHERE id = ?').get(req.params.id);
      if (!current) {
        return res.status(404).json({ error: 'Anuncio no encontrado' });
      }

      const nextAudiencia =
        audiencia !== undefined
          ? (typeof audiencia === 'string' ? audiencia : JSON.stringify(audiencia))
          : current.audiencia;

      const stmt = db.prepare(`
        UPDATE anuncios SET
          titulo = COALESCE(?, titulo),
          contenido = COALESCE(?, contenido),
          tipo = COALESCE(?, tipo),
          prioridad = COALESCE(?, prioridad),
          mostrar_cuadro_dashboard = COALESCE(?, mostrar_cuadro_dashboard),
          mostrar_ticker_dashboard = COALESCE(?, mostrar_ticker_dashboard),
          activo = COALESCE(?, activo),
          fecha_expiracion = ?,
          enlace_url = ?,
          enlace_texto = COALESCE(?, enlace_texto),
          imagen_url = ?,
          archivo_nombre = ?,
          archivo_url = ?,
          archivo_tamano = ?,
          audiencia = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `);

      stmt.run(
        titulo !== undefined ? titulo : null,
        contenido !== undefined ? contenido : null,
        tipo !== undefined ? tipo : null,
        prioridad !== undefined ? prioridad : null,
        mostrar_cuadro_dashboard !== undefined ? (mostrar_cuadro_dashboard ? 1 : 0) : null,
        mostrar_ticker_dashboard !== undefined ? (mostrar_ticker_dashboard ? 1 : 0) : null,
        activo !== undefined ? (activo ? 1 : 0) : null,
        fecha_expiracion !== undefined ? fecha_expiracion : current.fecha_expiracion,
        enlace_url !== undefined ? enlace_url : current.enlace_url,
        enlace_texto !== undefined ? enlace_texto : null,
        imagen_url !== undefined ? imagen_url : current.imagen_url,
        archivo_nombre !== undefined ? archivo_nombre : current.archivo_nombre,
        archivo_url !== undefined ? archivo_url : current.archivo_url,
        archivo_tamano !== undefined ? archivo_tamano : current.archivo_tamano,
        nextAudiencia,
        req.params.id
      );

      const updated = db.prepare('SELECT * FROM anuncios WHERE id = ?').get(req.params.id);
      res.json(parseAnuncioRow(updated));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/anuncios/:id', (req, res) => {
    try {
      db.prepare('DELETE FROM anuncios WHERE id = ?').run(req.params.id);
      res.json({ success: true, message: 'Anuncio eliminado' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Endpoints de Banner Slide de Noticias ---
  app.get('/api/noticias-banner', (req, res) => {
    try {
      // Auto-desactivar noticias vencidas
      try {
        const nowIso = new Date().toISOString();
        const activeWithExp = db
          .prepare('SELECT id, expira_en FROM noticias_banner WHERE activo = 1 AND expira_en IS NOT NULL')
          .all() as Array<{ id: string; expira_en: string }>;
        const nowMs = Date.now();
        for (const item of activeWithExp) {
          const ts = new Date(item.expira_en).getTime();
          if (!Number.isNaN(ts) && ts <= nowMs) {
            db.prepare('UPDATE noticias_banner SET activo = 0, updated_at = ? WHERE id = ?').run(nowIso, item.id);
          }
        }
      } catch {}

      const includeInactive = req.query.all === 'true';
      const query = includeInactive
        ? 'SELECT * FROM noticias_banner ORDER BY orden ASC, created_at DESC'
        : 'SELECT * FROM noticias_banner WHERE activo = 1 ORDER BY orden ASC, created_at DESC';
      const rows = db.prepare(query).all().map((r: any) => ({
        ...r,
        activo: Boolean(r.activo),
        videos: (() => {
          try { return JSON.parse(r.videos || '[]'); } catch { return []; }
        })(),
        archivos_adjuntos: (() => {
          try { return JSON.parse(r.archivos_adjuntos || '[]'); } catch { return []; }
        })()
      }));
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/noticias-banner/:id', (req, res) => {
    try {
      const row = db.prepare('SELECT * FROM noticias_banner WHERE id = ?').get(req.params.id) as any;
      if (!row) return res.status(404).json({ error: 'Noticia no encontrada' });
      res.json({
        ...row,
        activo: Boolean(row.activo),
        videos: (() => {
          try { return JSON.parse(row.videos || '[]'); } catch { return []; }
        })(),
        archivos_adjuntos: (() => {
          try { return JSON.parse(row.archivos_adjuntos || '[]'); } catch { return []; }
        })()
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/noticias-banner', (req, res) => {
    try {
      const {
        id = `not-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        titulo,
        subtitulo = null,
        categoria = 'Noticia',
        imagen_url,
        imagen_banner_url = null,
        contenido_html = '',
        videos = [],
        archivos_adjuntos = [],
        accion_click = 'landing',
        enlace_redireccion = null,
        enlace_texto = 'Más información',
        activo = true,
        orden = 0,
        duracion_horas = null,
        expira_en = null,
        autor_id = null,
        autor_nombre = 'Cruz Verde Salvadoreña'
      } = req.body;

      if (!titulo || !imagen_url) {
        return res.status(400).json({ error: 'Título e imagen destacada son obligatorios' });
      }

      db.prepare(`
        INSERT INTO noticias_banner (
          id, titulo, subtitulo, categoria, imagen_url, imagen_banner_url, contenido_html, videos,
          archivos_adjuntos, accion_click, enlace_redireccion, enlace_texto, activo, orden,
          duracion_horas, expira_en, autor_id, autor_nombre
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        titulo,
        subtitulo,
        categoria,
        imagen_url,
        imagen_banner_url,
        contenido_html,
        JSON.stringify(Array.isArray(videos) ? videos : []),
        JSON.stringify(Array.isArray(archivos_adjuntos) ? archivos_adjuntos : []),
        accion_click === 'url' ? 'url' : 'landing',
        enlace_redireccion,
        enlace_texto,
        activo ? 1 : 0,
        Number(orden || 0),
        duracion_horas !== null && duracion_horas !== undefined ? Number(duracion_horas) : null,
        expira_en || null,
        autor_id,
        autor_nombre
      );

      const created = db.prepare('SELECT * FROM noticias_banner WHERE id = ?').get(id) as any;
      res.json({
        ...created,
        activo: Boolean(created.activo),
        videos: (() => { try { return JSON.parse(created.videos || '[]'); } catch { return []; } })(),
        archivos_adjuntos: (() => { try { return JSON.parse(created.archivos_adjuntos || '[]'); } catch { return []; } })()
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/noticias-banner/:id', (req, res) => {
    try {
      const current = db.prepare('SELECT * FROM noticias_banner WHERE id = ?').get(req.params.id) as any;
      if (!current) return res.status(404).json({ error: 'Slide no encontrado' });

      const {
        titulo,
        subtitulo,
        categoria,
        imagen_url,
        imagen_banner_url,
        contenido_html,
        videos,
        archivos_adjuntos,
        accion_click,
        enlace_redireccion,
        enlace_texto,
        activo,
        orden,
        duracion_horas,
        expira_en
      } = req.body;

      db.prepare(`
        UPDATE noticias_banner SET
          titulo = COALESCE(?, titulo),
          subtitulo = ?,
          categoria = COALESCE(?, categoria),
          imagen_url = COALESCE(?, imagen_url),
          imagen_banner_url = ?,
          contenido_html = COALESCE(?, contenido_html),
          videos = COALESCE(?, videos),
          archivos_adjuntos = COALESCE(?, archivos_adjuntos),
          accion_click = COALESCE(?, accion_click),
          enlace_redireccion = ?,
          enlace_texto = COALESCE(?, enlace_texto),
          activo = COALESCE(?, activo),
          orden = COALESCE(?, orden),
          duracion_horas = ?,
          expira_en = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        titulo !== undefined ? titulo : null,
        subtitulo !== undefined ? subtitulo : current.subtitulo,
        categoria !== undefined ? categoria : null,
        imagen_url !== undefined ? imagen_url : null,
        imagen_banner_url !== undefined ? imagen_banner_url : current.imagen_banner_url,
        contenido_html !== undefined ? contenido_html : null,
        videos !== undefined ? JSON.stringify(Array.isArray(videos) ? videos : []) : null,
        archivos_adjuntos !== undefined ? JSON.stringify(Array.isArray(archivos_adjuntos) ? archivos_adjuntos : []) : null,
        accion_click !== undefined ? accion_click : null,
        enlace_redireccion !== undefined ? enlace_redireccion : current.enlace_redireccion,
        enlace_texto !== undefined ? enlace_texto : null,
        activo !== undefined ? (activo ? 1 : 0) : null,
        orden !== undefined ? Number(orden) : null,
        duracion_horas !== undefined
          ? duracion_horas !== null
            ? Number(duracion_horas)
            : null
          : current.duracion_horas,
        expira_en !== undefined ? expira_en : current.expira_en,
        req.params.id
      );

      const updated = db.prepare('SELECT * FROM noticias_banner WHERE id = ?').get(req.params.id) as any;
      res.json({
        ...updated,
        activo: Boolean(updated.activo),
        videos: (() => { try { return JSON.parse(updated.videos || '[]'); } catch { return []; } })(),
        archivos_adjuntos: (() => { try { return JSON.parse(updated.archivos_adjuntos || '[]'); } catch { return []; } })()
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/noticias-banner/:id', (req, res) => {
    try {
      db.prepare('DELETE FROM noticias_banner WHERE id = ?').run(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Endpoints de Noticias Countdown ---
  app.get('/api/noticias-countdown', (req, res) => {
    try {
      const includeInactive = req.query.all === 'true';
      const query = includeInactive
        ? 'SELECT * FROM noticias_countdown ORDER BY orden ASC, fecha_objetivo ASC'
        : 'SELECT * FROM noticias_countdown WHERE activo = 1 ORDER BY orden ASC, fecha_objetivo ASC';
      const rows = (db.prepare(query).all() as any[]).map((r) => ({
        ...r,
        activo: Boolean(r.activo),
        mostrar_meses: Boolean(r.mostrar_meses),
        usar_gradiente: Boolean(r.usar_gradiente),
      }));
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/noticias-countdown', (req, res) => {
    try {
      const b = req.body || {};
      const id = b.id || `cnt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      if (!b.nombre_evento || !b.fecha_objetivo) {
        return res.status(400).json({ error: 'Nombre del evento y fecha objetivo son obligatorios' });
      }
      db.prepare(`
        INSERT INTO noticias_countdown (
          id, nombre_evento, etiqueta_superior, subtitulo, fecha_objetivo, texto_finalizado,
          mostrar_meses, imagen_url, logo_url, posicion_imagen, posicion_logo, posicion_conteo,
          tipografia, tamano_titulo, color_fondo, color_fondo_secundario, usar_gradiente,
          color_texto, color_acento, color_caja_tiempo, color_texto_tiempo,
          enlace_url, enlace_texto, activo, orden, autor_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        b.nombre_evento,
        b.etiqueta_superior ?? 'Próximo Evento',
        b.subtitulo ?? null,
        b.fecha_objetivo,
        b.texto_finalizado ?? '¡El evento ha comenzado!',
        b.mostrar_meses === false ? 0 : 1,
        b.imagen_url ?? null,
        b.logo_url ?? null,
        b.posicion_imagen ?? 'izquierda',
        b.posicion_logo ?? 'izquierda',
        b.posicion_conteo ?? 'derecha',
        b.tipografia ?? 'jakarta',
        b.tamano_titulo ?? 'md',
        b.color_fondo ?? '#064e3b',
        b.color_fondo_secundario ?? '#0f172a',
        b.usar_gradiente === false ? 0 : 1,
        b.color_texto ?? '#ffffff',
        b.color_acento ?? '#34d399',
        b.color_caja_tiempo ?? '#022c22',
        b.color_texto_tiempo ?? '#ffffff',
        b.enlace_url ?? null,
        b.enlace_texto ?? 'Ver más detalles',
        b.activo === false ? 0 : 1,
        Number(b.orden ?? 0),
        b.autor_id ?? null
      );
      const created = db.prepare('SELECT * FROM noticias_countdown WHERE id = ?').get(id) as any;
      res.json({
        ...created,
        activo: Boolean(created.activo),
        mostrar_meses: Boolean(created.mostrar_meses),
        usar_gradiente: Boolean(created.usar_gradiente),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/noticias-countdown/:id', (req, res) => {
    try {
      const current = db.prepare('SELECT * FROM noticias_countdown WHERE id = ?').get(req.params.id) as any;
      if (!current) return res.status(404).json({ error: 'Countdown no encontrado' });
      const b = req.body || {};
      db.prepare(`
        UPDATE noticias_countdown SET
          nombre_evento = COALESCE(?, nombre_evento),
          etiqueta_superior = ?,
          subtitulo = ?,
          fecha_objetivo = COALESCE(?, fecha_objetivo),
          texto_finalizado = COALESCE(?, texto_finalizado),
          mostrar_meses = COALESCE(?, mostrar_meses),
          imagen_url = ?,
          logo_url = ?,
          posicion_imagen = COALESCE(?, posicion_imagen),
          posicion_logo = COALESCE(?, posicion_logo),
          posicion_conteo = COALESCE(?, posicion_conteo),
          tipografia = COALESCE(?, tipografia),
          tamano_titulo = COALESCE(?, tamano_titulo),
          color_fondo = COALESCE(?, color_fondo),
          color_fondo_secundario = COALESCE(?, color_fondo_secundario),
          usar_gradiente = COALESCE(?, usar_gradiente),
          color_texto = COALESCE(?, color_texto),
          color_acento = COALESCE(?, color_acento),
          color_caja_tiempo = COALESCE(?, color_caja_tiempo),
          color_texto_tiempo = COALESCE(?, color_texto_tiempo),
          enlace_url = ?,
          enlace_texto = COALESCE(?, enlace_texto),
          activo = COALESCE(?, activo),
          orden = COALESCE(?, orden),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        b.nombre_evento !== undefined ? b.nombre_evento : null,
        b.etiqueta_superior !== undefined ? b.etiqueta_superior : current.etiqueta_superior,
        b.subtitulo !== undefined ? b.subtitulo : current.subtitulo,
        b.fecha_objetivo !== undefined ? b.fecha_objetivo : null,
        b.texto_finalizado !== undefined ? b.texto_finalizado : null,
        b.mostrar_meses !== undefined ? (b.mostrar_meses ? 1 : 0) : null,
        b.imagen_url !== undefined ? b.imagen_url : current.imagen_url,
        b.logo_url !== undefined ? b.logo_url : current.logo_url,
        b.posicion_imagen !== undefined ? b.posicion_imagen : null,
        b.posicion_logo !== undefined ? b.posicion_logo : null,
        b.posicion_conteo !== undefined ? b.posicion_conteo : null,
        b.tipografia !== undefined ? b.tipografia : null,
        b.tamano_titulo !== undefined ? b.tamano_titulo : null,
        b.color_fondo !== undefined ? b.color_fondo : null,
        b.color_fondo_secundario !== undefined ? b.color_fondo_secundario : null,
        b.usar_gradiente !== undefined ? (b.usar_gradiente ? 1 : 0) : null,
        b.color_texto !== undefined ? b.color_texto : null,
        b.color_acento !== undefined ? b.color_acento : null,
        b.color_caja_tiempo !== undefined ? b.color_caja_tiempo : null,
        b.color_texto_tiempo !== undefined ? b.color_texto_tiempo : null,
        b.enlace_url !== undefined ? b.enlace_url : current.enlace_url,
        b.enlace_texto !== undefined ? b.enlace_texto : null,
        b.activo !== undefined ? (b.activo ? 1 : 0) : null,
        b.orden !== undefined ? Number(b.orden) : null,
        req.params.id
      );
      const updated = db.prepare('SELECT * FROM noticias_countdown WHERE id = ?').get(req.params.id) as any;
      res.json({
        ...updated,
        activo: Boolean(updated.activo),
        mostrar_meses: Boolean(updated.mostrar_meses),
        usar_gradiente: Boolean(updated.usar_gradiente),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/noticias-countdown/:id', (req, res) => {
    try {
      db.prepare('DELETE FROM noticias_countdown WHERE id = ?').run(req.params.id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Dashboard Stats ---
  app.get('/api/stats', (req, res) => {
    try {
      const totalSocorristas = db.prepare('SELECT COUNT(*) as count FROM socorristas').get().count;
      const activos = db.prepare("SELECT COUNT(*) as count FROM socorristas WHERE estado = 'Activo'").get().count;
      const inactivos = db.prepare("SELECT COUNT(*) as count FROM socorristas WHERE estado = 'Inactivo'").get().count;
      const hombres = db.prepare("SELECT COUNT(*) as count FROM socorristas WHERE sexo = 'Masculino'").get().count;
      const mujeres = db.prepare("SELECT COUNT(*) as count FROM socorristas WHERE sexo = 'Femenino'").get().count;
      const seccionalesActivas = db.prepare("SELECT COUNT(*) as count FROM seccionales WHERE estado = 'Activa'").get().count;
      const cursosActivos = db.prepare('SELECT COUNT(*) as count FROM cursos').get().count;
      
      // Certifications near expiration (e.g., within 30 days)
      const thirtyDaysFromNow = new Date();
      thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);
      const thirtyDaysStr = getElSalvadorDateString(thirtyDaysFromNow);
      const todayStr = getElSalvadorDateString();
      
      const certsPorVencer = db.prepare("SELECT COUNT(*) as count FROM socorrista_cursos WHERE fecha_vencimiento BETWEEN ? AND ?").get(todayStr, thirtyDaysStr).count;

      // Chart Data: Elementos por seccional
      const elementosPorSeccional = db.prepare(`
        SELECT s.nombre, COUNT(so.id) as cantidad
        FROM seccionales s
        LEFT JOIN socorristas so ON s.id = so.seccional_id
        GROUP BY s.id
      `).all();

      // Chart Data: Cursos más comunes
      const cursosComunes = db.prepare(`
        SELECT c.nombre, COUNT(sc.id) as cantidad
        FROM cursos c
        LEFT JOIN socorrista_cursos sc ON c.id = sc.curso_id
        GROUP BY c.id
        ORDER BY cantidad DESC
        LIMIT 5
      `).all();

      // Chart Data: Certificaciones vencidas vs activas
      const certsActivas = db.prepare("SELECT COUNT(*) as count FROM socorrista_cursos WHERE fecha_vencimiento >= ?").get(todayStr).count;
      const certsVencidas = db.prepare("SELECT COUNT(*) as count FROM socorrista_cursos WHERE fecha_vencimiento < ?").get(todayStr).count;

      res.json({
        kpis: {
          totalSocorristas, activos, inactivos, hombres, mujeres, seccionalesActivas, cursosActivos, certsPorVencer
        },
        charts: {
          elementosPorSeccional,
          cursosComunes,
          certificaciones: { activas: certsActivas, vencidas: certsVencidas }
        }
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Seccionales ---
  app.get('/api/seccionales', (req, res) => {
    const seccionales = db.prepare('SELECT * FROM seccionales').all();
    res.json(seccionales);
  });

  app.post('/api/seccionales', (req, res) => {
    const { nombre, direccion, telefono1, telefono2, director, subdirector, estado } = req.body;
    try {
      const stmt = db.prepare('INSERT INTO seccionales (nombre, direccion, telefono1, telefono2, director, subdirector, estado) VALUES (?, ?, ?, ?, ?, ?, ?)');
      const info = stmt.run(nombre, direccion, telefono1, telefono2, director, subdirector, estado || 'Activa');
      res.json({ id: info.lastInsertRowid });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Cursos ---
  app.get('/api/cursos', (req, res) => {
    const cursos = db.prepare('SELECT * FROM cursos').all();
    res.json(cursos);
  });

  app.post('/api/cursos', (req, res) => {
    const { nombre, descripcion, duracion, vigencia_meses } = req.body;
    try {
      const stmt = db.prepare('INSERT INTO cursos (nombre, descripcion, duracion, vigencia_meses) VALUES (?, ?, ?, ?)');
      const info = stmt.run(nombre, descripcion, duracion, vigencia_meses);
      res.json({ id: info.lastInsertRowid });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Socorristas ---
  app.get('/api/socorristas', (req, res) => {
    const socorristas = db.prepare(`
      SELECT so.*, s.nombre as seccional_nombre 
      FROM socorristas so
      LEFT JOIN seccionales s ON so.seccional_id = s.id
    `).all();
    res.json(socorristas);
  });

  app.get('/api/socorristas/:id', (req, res) => {
    const socorrista = db.prepare(`
      SELECT so.*, s.nombre as seccional_nombre 
      FROM socorristas so
      LEFT JOIN seccionales s ON so.seccional_id = s.id
      WHERE so.id = ?
    `).get(req.params.id);
    
    if (!socorrista) return res.status(404).json({ error: 'Not found' });

    const cursos = db.prepare(`
      SELECT sc.*, c.nombre as curso_nombre, c.vigencia_meses
      FROM socorrista_cursos sc
      JOIN cursos c ON sc.curso_id = c.id
      WHERE sc.socorrista_id = ?
    `).all(req.params.id);

    res.json({ ...socorrista, cursos });
  });

  app.post('/api/socorristas/:id/cursos', (req, res) => {
    const { curso_id, anio, fecha_certificacion, fecha_vencimiento } = req.body;
    try {
      const stmt = db.prepare('INSERT INTO socorrista_cursos (socorrista_id, curso_id, anio, fecha_certificacion, fecha_vencimiento) VALUES (?, ?, ?, ?, ?)');
      const info = stmt.run(req.params.id, curso_id, anio, fecha_certificacion, fecha_vencimiento);
      res.json({ id: info.lastInsertRowid });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Auto-generate carnet: CVS-0000-AA
  function generateCarnet(primer_nombre, primer_apellido) {
    const lastCarnetRow = db.prepare("SELECT carnet FROM socorristas ORDER BY id DESC LIMIT 1").get();
    let nextNum = 1;
    if (lastCarnetRow && lastCarnetRow.carnet) {
      const parts = lastCarnetRow.carnet.split('-');
      if (parts.length === 3) {
        nextNum = parseInt(parts[1], 10) + 1;
      }
    }
    const numStr = nextNum.toString().padStart(4, '0');
    const initials = ((primer_nombre || '').charAt(0) + (primer_apellido || '').charAt(0)).toUpperCase();
    return `CVS-${numStr}-${initials}`;
  }

  app.post('/api/socorristas', upload.single('foto'), (req, res) => {
    const {
      primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
      fecha_nacimiento, telefono, direccion, seccional_id, sexo, fecha_ingreso, dui
    } = req.body;
    
    const foto_url = req.file ? `/uploads/${req.file.filename}` : null;
    const carnet = generateCarnet(primer_nombre, primer_apellido);

    try {
      const stmt = db.prepare(`
        INSERT INTO socorristas 
        (carnet, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, fecha_nacimiento, telefono, direccion, seccional_id, sexo, fecha_ingreso, foto_url, cargo_institucional, cargo_administrativo, segundo_cargo_administrativo, dui, tipo_sangre, email) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const info = stmt.run(carnet, primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, fecha_nacimiento, telefono, direccion, seccional_id, sexo, fecha_ingreso, foto_url, req.body.cargo_institucional || null, req.body.cargo_administrativo || null, req.body.segundo_cargo_administrativo || null, dui || null, req.body.tipo_sangre || 'N/A', req.body.email || null);
      res.json({ id: info.lastInsertRowid, carnet });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/socorristas/:id/estado', (req, res) => {
    const { estado } = req.body;
    try {
      const stmt = db.prepare('UPDATE socorristas SET estado = ? WHERE id = ?');
      stmt.run(estado, req.params.id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/socorristas/:id', upload.single('foto'), (req, res) => {
    const {
      primer_nombre, segundo_nombre, primer_apellido, segundo_apellido,
      fecha_nacimiento, telefono, direccion, seccional_id, sexo, fecha_ingreso,
      cargo_institucional, cargo_administrativo, segundo_cargo_administrativo, dui, tipo_sangre, email
    } = req.body;
    
    try {
      let stmt;
      if (req.file) {
        const foto_url = `/uploads/${req.file.filename}`;
        stmt = db.prepare(`
          UPDATE socorristas SET 
          primer_nombre = ?, segundo_nombre = ?, primer_apellido = ?, segundo_apellido = ?, 
          fecha_nacimiento = ?, telefono = ?, direccion = ?, seccional_id = ?, sexo = ?, fecha_ingreso = ?, foto_url = ?,
          cargo_institucional = ?, cargo_administrativo = ?, segundo_cargo_administrativo = ?, dui = ?, tipo_sangre = ?, email = ?
          WHERE id = ?
        `);
        stmt.run(primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, fecha_nacimiento, telefono, direccion, seccional_id, sexo, fecha_ingreso, foto_url, cargo_institucional || null, cargo_administrativo || null, segundo_cargo_administrativo || null, dui || null, tipo_sangre || 'N/A', email || null, req.params.id);
      } else {
        stmt = db.prepare(`
          UPDATE socorristas SET 
          primer_nombre = ?, segundo_nombre = ?, primer_apellido = ?, segundo_apellido = ?, 
          fecha_nacimiento = ?, telefono = ?, direccion = ?, seccional_id = ?, sexo = ?, fecha_ingreso = ?,
          cargo_institucional = ?, cargo_administrativo = ?, segundo_cargo_administrativo = ?, dui = ?, tipo_sangre = ?, email = ?
          WHERE id = ?
        `);
        stmt.run(primer_nombre, segundo_nombre, primer_apellido, segundo_apellido, fecha_nacimiento, telefono, direccion, seccional_id, sexo, fecha_ingreso, cargo_institucional || null, cargo_administrativo || null, segundo_cargo_administrativo || null, dui || null, tipo_sangre || 'N/A', email || null, req.params.id);
      }
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/socorristas/:id/carnet', upload.single('carnet'), (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No image uploaded' });
      }
      const carnet_generado_url = `/uploads/${req.file.filename}`;
      const stmt = db.prepare('UPDATE socorristas SET carnet_generado_url = ? WHERE id = ?');
      stmt.run(carnet_generado_url, req.params.id);
      res.json({ success: true, carnet_generado_url });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/configuracion', (req, res) => {
    try {
      const stmt = db.prepare('SELECT clave, valor FROM configuracion');
      const rows = stmt.all();
      const config = rows.reduce((acc: any, row: any) => {
        if (typeof row.clave === 'string' && row.clave.startsWith('emergencias_api_')) {
          // Bóveda interna de credenciales de API REST: nunca exponer vía /api/configuracion
          return acc;
        }
        if (row.clave === 'smtp_pass') {
          // Proteger credencial sensible: nunca exponer el texto plano por API
          acc['smtp_pass'] = row.valor ? '••••••••' : '';
          acc['smtp_has_password'] = !!row.valor;
        } else {
          acc[row.clave] = row.valor;
        }
        return acc;
      }, {});
      res.json(config);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const handleUpsertConfiguracion = (req: any, res: any) => {
    try {
      const config = req.body || {};
      const stmt = db.prepare('INSERT OR REPLACE INTO configuracion (id, clave, valor) VALUES ((SELECT id FROM configuracion WHERE clave = ?), ?, ?)');
      
      const transaction = db.transaction((conf) => {
        for (const [clave, valor] of Object.entries(conf)) {
          if (clave.startsWith('emergencias_api_')) {
            continue;
          }
          // Si el cliente envía la máscara '••••••••', no sobrescribir la contraseña real
          if (clave === 'smtp_pass' && (valor === '••••••••' || !valor)) {
            continue;
          }
          const serialized = (valor !== null && typeof valor === 'object') ? JSON.stringify(valor) : String(valor ?? '');
          stmt.run(clave, clave, serialized);
        }
      });
      
      transaction(config);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  };

  app.put('/api/configuracion', handleUpsertConfiguracion);
  app.post('/api/configuracion', handleUpsertConfiguracion);

  // --- API: Solicitudes de Registro (Garantiza captura sin fallar por RLS de Supabase) ---
  app.get('/api/solicitudes-registro', (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM solicitudes_registro ORDER BY fecha_solicitud DESC').all();
      res.json(rows);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/solicitudes-registro', (req, res) => {
    try {
      const s = req.body;
      if (!s.email) {
        return res.status(400).json({ error: 'Email es requerido' });
      }
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO solicitudes_registro (
          id, auth_user_id, nombre_completo, email, telefono, seccional_id, seccional_nombre, carnet, tipo_usuario, motivo, estado, fecha_solicitud
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(
        s.id || `sol-${Date.now()}`,
        s.auth_user_id || null,
        s.nombre_completo || 'Solicitante',
        s.email.toLowerCase().trim(),
        s.telefono || '',
        s.seccional_id ? Number(s.seccional_id) : null,
        s.seccional_nombre || '',
        s.carnet || null,
        s.tipo_usuario || 'socorrista',
        s.motivo || 'Solicitud de acceso al sistema institucional',
        s.estado || 'pendiente',
        s.fecha_solicitud || getElSalvadorIsoTimestamp()
      );
      res.json({ success: true, message: 'Solicitud guardada en servidor' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/solicitudes-registro/:id', (req, res) => {
    try {
      const { id } = req.params;
      const { estado, notas_admin, email, auth_user_id } = req.body;
      const stmt = db.prepare(`
        UPDATE solicitudes_registro 
        SET estado = ?, notas_admin = ?, fecha_revision = CURRENT_TIMESTAMP 
        WHERE id = ? 
           OR (email = ? AND email IS NOT NULL) 
           OR (auth_user_id = ? AND auth_user_id IS NOT NULL)
      `);
      stmt.run(estado || 'aprobado', notas_admin || null, id, email || id, auth_user_id || id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/solicitudes-registro/:id', (req, res) => {
    try {
      const { id } = req.params;
      const stmt = db.prepare(`
        DELETE FROM solicitudes_registro 
        WHERE id = ? OR email = ? OR auth_user_id = ?
      `);
      stmt.run(id, id, id);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/verificacion/:carnet', (req, res) => {
    try {
      const stmt = db.prepare(`
        SELECT s.*, sec.nombre as seccional_nombre 
        FROM socorristas s 
        LEFT JOIN seccionales sec ON s.seccional_id = sec.id 
        WHERE s.carnet = ?
      `);
      const socorrista = stmt.get(req.params.carnet);
      if (socorrista) {
        res.json(socorrista);
      } else {
        res.status(404).json({ error: 'Carnet no encontrado' });
      }
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- FORMULARIOS API ---
  app.get('/api/formularios', (req, res) => {
    try {
      const rows = db.prepare(`
        SELECT f.*, COUNT(r.id) as respuestas_count 
        FROM formularios f 
        LEFT JOIN formulario_respuestas r ON f.id = r.formulario_id 
        GROUP BY f.id 
        ORDER BY f.created_at DESC
      `).all();
      res.json(rows.map((r: any) => ({
        ...r,
        requiere_autenticacion: Boolean(r.requiere_autenticacion),
        activo: Boolean(r.activo),
        campos: JSON.parse(r.campos || '[]')
      })));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/formularios/:idOrSlug', (req, res) => {
    try {
      const { idOrSlug } = req.params;
      const isNum = !isNaN(Number(idOrSlug));
      const row: any = isNum
        ? db.prepare('SELECT * FROM formularios WHERE id = ?').get(idOrSlug)
        : db.prepare('SELECT * FROM formularios WHERE slug = ?').get(idOrSlug);
      
      if (!row) return res.status(404).json({ error: 'Formulario no encontrado' });
      
      const count = db.prepare('SELECT COUNT(*) as c FROM formulario_respuestas WHERE formulario_id = ?').get(row.id) as any;

      res.json({
        ...row,
        respuestas_count: count?.c || 0,
        requiere_autenticacion: Boolean(row.requiere_autenticacion),
        activo: Boolean(row.activo),
        campos: JSON.parse(row.campos || '[]')
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/formularios', (req, res) => {
    try {
      const { titulo, descripcion, categoria, requiere_autenticacion, activo, campos, creado_por, creado_por_nombre, mensaje_exito } = req.body;
      const baseSlug = (req.body.slug || titulo || 'formulario')
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');
      const slug = baseSlug + '-' + Math.random().toString(36).substring(2, 6);
      
      const stmt = db.prepare(`
        INSERT INTO formularios (slug, titulo, descripcion, categoria, requiere_autenticacion, activo, campos, creado_por, creado_por_nombre, mensaje_exito)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const info = stmt.run(
        slug,
        titulo,
        descripcion || null,
        categoria || 'General',
        requiere_autenticacion ? 1 : 0,
        activo !== false ? 1 : 0,
        JSON.stringify(campos || []),
        creado_por || null,
        creado_por_nombre || 'Cruz Verde Salvadoreña',
        mensaje_exito || '¡Muchas gracias! Tu respuesta ha sido registrada exitosamente en el sistema.'
      );
      res.json({ success: true, id: info.lastInsertRowid, slug });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put('/api/formularios/:id', (req, res) => {
    try {
      const { id } = req.params;
      const { titulo, descripcion, categoria, requiere_autenticacion, activo, campos, mensaje_exito } = req.body;
      const stmt = db.prepare(`
        UPDATE formularios 
        SET titulo = ?, descripcion = ?, categoria = ?, requiere_autenticacion = ?, activo = ?, campos = ?, mensaje_exito = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `);
      stmt.run(
        titulo,
        descripcion || null,
        categoria || 'General',
        requiere_autenticacion ? 1 : 0,
        activo !== false ? 1 : 0,
        JSON.stringify(campos || []),
        mensaje_exito || null,
        id
      );
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.delete('/api/formularios/:id', (req, res) => {
    try {
      const { id } = req.params;
      db.prepare('DELETE FROM formulario_respuestas WHERE formulario_id = ?').run(id);
      db.prepare('DELETE FROM formularios WHERE id = ?').run(id);
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get('/api/formularios/:id/respuestas', (req, res) => {
    try {
      const { id } = req.params;
      const rows = db.prepare('SELECT * FROM formulario_respuestas WHERE formulario_id = ? ORDER BY created_at DESC').all(id);
      res.json(rows.map((r: any) => ({
        ...r,
        respuestas: JSON.parse(r.respuestas || '{}')
      })));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/formularios/:id/respuestas', (req, res) => {
    try {
      const { id } = req.params;
      const { usuario_id, usuario_nombre, usuario_email, respuestas } = req.body;
      const stmt = db.prepare(`
        INSERT INTO formulario_respuestas (formulario_id, usuario_id, usuario_nombre, usuario_email, respuestas, ip_origen)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
      const info = stmt.run(
        id,
        usuario_id || null,
        usuario_nombre || null,
        usuario_email || null,
        JSON.stringify(respuestas || {}),
        String(ip)
      );
      res.json({ success: true, id: info.lastInsertRowid });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.delete('/api/formulario_respuestas/:id', (req, res) => {
    try {
      const { id } = req.params;
      db.prepare('DELETE FROM formulario_respuestas WHERE id = ?').run(id);
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // --- Endpoints de Soporte Técnico e Incidencias ---
  app.get('/api/soporte', (req, res) => {
    try {
      const showAll = req.query.all === 'true';
      const usuarioId = String(req.query.usuario_id || '').trim();
      const usuarioEmail = String(req.query.usuario_email || '').trim().toLowerCase();

      let rows: any[] = [];
      if (showAll) {
        rows = db.prepare('SELECT * FROM soporte_tickets ORDER BY created_at DESC').all();
      } else {
        rows = db
          .prepare(
            `SELECT * FROM soporte_tickets
             WHERE (usuario_id IS NOT NULL AND usuario_id = ?)
                OR (usuario_email IS NOT NULL AND LOWER(usuario_email) = ?)
             ORDER BY created_at DESC`
          )
          .all(usuarioId, usuarioEmail);
      }

      res.json(
        rows.map((r: any) => ({
          ...r,
          imagenes: (() => {
            try {
              return JSON.parse(r.imagenes || '[]');
            } catch {
              return [];
            }
          })(),
        }))
      );
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/soporte', (req, res) => {
    try {
      const {
        id = `sop-${Date.now()}`,
        folio,
        usuario_id = null,
        usuario_nombre = 'Usuario',
        usuario_email = null,
        seccional_id = null,
        seccional_nombre = null,
        motivo,
        tipo_caso = 'Sistema',
        descripcion,
        imagenes = [],
        ruta_origen = null,
        estado = 'Pendiente',
      } = req.body;

      if (!motivo || !descripcion) {
        return res.status(400).json({ error: 'Motivo y descripción son obligatorios' });
      }

      db.prepare(
        `INSERT OR REPLACE INTO soporte_tickets (
          id, folio, usuario_id, usuario_nombre, usuario_email,
          seccional_id, seccional_nombre, motivo, tipo_caso, descripcion,
          imagenes, ruta_origen, estado, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM soporte_tickets WHERE id = ?), CURRENT_TIMESTAMP), CURRENT_TIMESTAMP)`
      ).run(
        id,
        folio || `SOP-${Date.now()}`,
        usuario_id,
        usuario_nombre,
        usuario_email,
        seccional_id,
        seccional_nombre,
        motivo,
        tipo_caso,
        descripcion,
        JSON.stringify(imagenes || []),
        ruta_origen,
        estado,
        id
      );

      res.json({ success: true, id });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.patch('/api/soporte/:id', (req, res) => {
    try {
      const { id } = req.params;
      const { estado, nota_resolucion, atendido_por_id, atendido_por_nombre, fecha_finalizacion } = req.body;

      db.prepare(
        `UPDATE soporte_tickets
         SET estado = COALESCE(?, estado),
             nota_resolucion = ?,
             atendido_por_id = COALESCE(?, atendido_por_id),
             atendido_por_nombre = COALESCE(?, atendido_por_nombre),
             fecha_finalizacion = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(
        estado || null,
        nota_resolucion ?? null,
        atendido_por_id || null,
        atendido_por_nombre || null,
        fecha_finalizacion || null,
        id
      );

      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // --- Geolocalización segura del cliente para auditoría de intentos de inicio de sesión ---
  const clientGeoCache = new Map<
    string,
    {
      expiresAt: number;
      data: {
        ip: string;
        country: string | null;
        country_code: string | null;
        city: string | null;
        region: string | null;
        isp: string | null;
      };
    }
  >();

  const isPublicRoutableIp = (rawIp: string): boolean => {
    const ip = rawIp.trim();
    if (!ip || ip.length > 45) return false;

    const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (ipv4Match) {
      const octets = ipv4Match.slice(1).map((n) => Number(n));
      if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return false;
      const [a, b] = octets;
      if (a === 0 || a === 10 || a === 127) return false;
      if (a === 169 && b === 254) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
      if (a === 192 && b === 168) return false;
      if (a === 100 && b >= 64 && b <= 127) return false;
      if (a >= 224) return false;
      return true;
    }

    if (/^[0-9a-fA-F:]{2,39}$/.test(ip) && ip.includes(':')) {
      const lower = ip.toLowerCase();
      if (
        lower === '::1' ||
        lower === '::' ||
        lower.startsWith('fc') ||
        lower.startsWith('fd') ||
        lower.startsWith('fe80')
      ) {
        return false;
      }
      return true;
    }
    return false;
  };

  app.get('/api/client-geo', async (req, res) => {
    try {
      const cfIp = typeof req.headers['cf-connecting-ip'] === 'string' ? req.headers['cf-connecting-ip'] : '';
      const xff = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0] : '';
      const realIp = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'] : '';
      const rawIp = (cfIp || xff || realIp || req.socket.remoteAddress || '').trim().replace(/^::ffff:/i, '');

      const headerCountryCode = String(
        req.headers['cf-ipcountry'] ||
          req.headers['x-vercel-ip-country'] ||
          req.headers['x-appengine-country'] ||
          ''
      )
        .trim()
        .toUpperCase()
        .slice(0, 8);
      const headerCity = String(req.headers['x-appengine-city'] || req.headers['x-vercel-ip-city'] || '')
        .trim()
        .slice(0, 80);
      const headerRegion = String(req.headers['x-appengine-region'] || req.headers['x-vercel-ip-country-region'] || '')
        .trim()
        .slice(0, 80);

      const basePayload = {
        ip: rawIp || 'Desconocida',
        country: headerCountryCode && headerCountryCode !== 'ZZ' ? headerCountryCode : null,
        country_code: headerCountryCode && headerCountryCode !== 'ZZ' ? headerCountryCode : null,
        city: headerCity || null,
        region: headerRegion || null,
        isp: null as string | null,
      };

      if (!isPublicRoutableIp(rawIp)) {
        return res.json(basePayload);
      }

      const cached = clientGeoCache.get(rawIp);
      if (cached && cached.expiresAt > Date.now()) {
        return res.json(cached.data);
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      try {
        const geoRes = await fetch(`https://ipwho.is/${encodeURIComponent(rawIp)}`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (geoRes.ok) {
          const geoJson: any = await geoRes.json();
          if (geoJson && geoJson.success !== false) {
            const enriched = {
              ip: rawIp,
              country: typeof geoJson.country === 'string' ? geoJson.country.slice(0, 80) : basePayload.country,
              country_code:
                typeof geoJson.country_code === 'string'
                  ? geoJson.country_code.toUpperCase().slice(0, 8)
                  : basePayload.country_code,
              city: typeof geoJson.city === 'string' ? geoJson.city.slice(0, 80) : basePayload.city,
              region: typeof geoJson.region === 'string' ? geoJson.region.slice(0, 80) : basePayload.region,
              isp:
                typeof geoJson.connection?.isp === 'string'
                  ? geoJson.connection.isp.slice(0, 100)
                  : typeof geoJson.connection?.org === 'string'
                  ? geoJson.connection.org.slice(0, 100)
                  : null,
            };
            if (clientGeoCache.size >= 500) {
              const firstKey = clientGeoCache.keys().next().value;
              if (firstKey) clientGeoCache.delete(firstKey);
            }
            clientGeoCache.set(rawIp, { expiresAt: Date.now() + 10 * 60 * 1000, data: enriched });
            return res.json(enriched);
          }
        }
      } catch {
        // Silencioso: devolver datos base si el proveedor tarda
      } finally {
        clearTimeout(timeout);
      }

      return res.json(basePayload);
    } catch {
      return res.json({
        ip: 'Desconocida',
        country: null,
        country_code: null,
        city: null,
        region: null,
        isp: null,
      });
    }
  });

  // --- Proxy Seguro de Estadísticas de Emergencias en Tiempo Real (cruzverdesv.org) ---
  registerEmergenciasRoutes(app, db);

  // --- Vite Integration ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: {
          ignored: ['**/assets/**', '**/dist/**', '**/*.db*'],
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
