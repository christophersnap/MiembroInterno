/**
 * Helper de plantillas, estilos y notificaciones por correo para Cruz Verde Salvadoreña
 * Soporta personalización de colores de header, footer, fuentes, logos y remitente No-Reply.
 */
import { getOfficialLoginUrl, getOfficialSolicitudPdfUrl } from '../utils/appUrl';
import { formatFechaHoraSV } from '../utils/dateUtils';

export interface EmailDesignConfig {
  headerColor?: string;
  headerTextColor?: string;
  footerColor?: string;
  footerTextColor?: string;
  fontTitle?: string;
  fontBody?: string;
  logoUrl?: string;
  mostrarLogo?: boolean;
  leyendaNoReply?: string;
  telefonoContacto?: string;
}

export interface EmailTemplateParams {
  remitenteNombre: string;
  remitenteCorreo: string;
  destinatarioCorreo: string;
  destinatarioNombre: string;
  asunto: string;
  numeroSolicitud?: string;
  seccionalNombre?: string;
  rolNombre?: string;
  rolAsignado?: string;
  temporalPassword?: string;
  mensajePersonalizado?: string;
  loginUrl?: string;
}

export interface DatosSolicitudCompra {
  numeroSolicitud: string;
  folio?: string;
  fecha: string;
  fechaEnvio?: string;
  horaSolicitud?: string;
  seccional: string;
  solicitante: string;
  cargoSolicitante?: string;
  director?: string;
  subdirector?: string;
  tipo?: string;
  estado?: string;
  vehiculoOEquipo?: string;
  vehiculoPlaca?: string;
  vehiculoDescripcion?: string;
  esParaVehiculo?: boolean;
  urgencia?: 'Baja' | 'Media' | 'Alta' | 'Urgente' | 'Normal' | 'Emergencia';
  justificacion: string;
  proveedorSugerido?: string | null;
  items?: Array<{
    descripcion: string;
    cantidad: number;
    unidad?: string;
    precioEstimado?: number;
    subtotal?: number;
  }>;
  totalEstimado?: number | null;
  cotizacionesCount?: number;
  fechaAprobacionTexto?: string | null;
  aprobadoPor?: string | null;
  fechaFinalizacionTexto?: string | null;
  finalizadoPor?: string | null;
  historialEstados?: Array<{
    estado_anterior?: string | null;
    estado_nuevo: string;
    fecha: string;
    usuario_nombre: string;
    comentario?: string | null;
  }>;
  mostrarCosto?: boolean;
  mostrarProveedor?: boolean;
  mostrarVehiculo?: boolean;
  mostrarUrgencia?: boolean;
  mostrarCargo?: boolean;
  mostrarCotizaciones?: boolean;
  mostrarHistorialEstados?: boolean;
  logoUrl?: string;
  subtituloSecundario?: string;
  nombreArchivoPdf?: string;
  pdfUrl?: string;
}

export interface DatosSolicitudCombustible {
  codigoSolicitud: string;
  folio?: string;
  fecha?: string;
  fechaEnvio?: string;
  horaSolicitud?: string;
  seccional?: string;
  seccionalNombre?: string;
  director?: string;
  subdirector?: string;
  solicitante?: string;
  telefonoSolicitante?: string;
  correoSolicitante?: string;
  actividad?: string;
  entregoLiquidacionAnterior?: boolean;
  motivoNoLiquidacion?: string;
  observaciones?: string;
  vehiculo?: string;
  vehiculoAsignado?: string;
  placa?: string;
  kilometrajeActual?: string;
  misionOJustificacion?: string;
  tipoCombustible?: string;
  galonesSolicitados?: number | string;
  cantidadDinero?: number | string;
  combustibleSolicitado?: string;
  cuponOVales?: string;
  nombreArchivoPdf?: string;
  pdfUrl?: string;
  logoUrl?: string;
  subtituloSecundario?: string;
  mostrarVehiculo?: boolean;
  mostrarPlaca?: boolean;
  mostrarGalones?: boolean;
  mostrarTipoGasolina?: boolean;
  mostrarCantidadDinero?: boolean;
}

// Configuración de diseño por defecto institucional
export const DEFAULT_EMAIL_DESIGN: Required<EmailDesignConfig> = {
  headerColor: '#15803d',
  headerTextColor: '#ffffff',
  footerColor: '#f9fafb',
  footerTextColor: '#6b7280',
  fontTitle: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  fontBody: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  logoUrl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c2/Cruz_Verde_Salvadore%C3%B1a.png/120px-Cruz_Verde_Salvadore%C3%B1a.png',
  mostrarLogo: true,
  leyendaNoReply: 'Este es un mensaje institucional automático generado por el Sistema Interno de Cruz Verde Salvadoreña. Por favor no responda a esta dirección de correo electrónico ya que es una casilla no monitoreada. Para consultas oficiales, comuníquese con la jefatura de su seccional o la administración nacional.',
  telefonoContacto: '2284-5792 / 7695-7911'
};

export function getStoredDesignConfig(): Partial<EmailDesignConfig> {
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('cruz_verde_email_design');
      if (stored) {
        const parsed = JSON.parse(stored);
        const normalizedPhone =
          typeof parsed.telefonoContacto === 'string' && parsed.telefonoContacto.trim()
            ? parsed.telefonoContacto.replace(/2284-0000/g, '2284-5792')
            : undefined;
        return {
          headerColor: parsed.headerColor,
          headerTextColor: parsed.headerTextColor,
          footerColor: parsed.footerColor,
          footerTextColor: parsed.footerTextColor,
          fontTitle: parsed.fontTitle ? `'${parsed.fontTitle}', -apple-system, BlinkMacSystemFont, sans-serif` : undefined,
          fontBody: parsed.fontBody ? `'${parsed.fontBody}', -apple-system, BlinkMacSystemFont, sans-serif` : undefined,
          logoUrl: parsed.logoUrl,
          mostrarLogo: parsed.mostrarLogo !== undefined ? parsed.mostrarLogo : true,
          leyendaNoReply: parsed.leyendaNoReply,
          telefonoContacto: normalizedPhone
        };
      }
    } catch (e) {
      // Ignorar error de parsing
    }
  }
  return {};
}

/**
 * 1. Genera el correo de Aprobación de Cuenta de Usuario
 */
export function generarHtmlCorreoAprobacion(params: EmailTemplateParams, design?: EmailDesignConfig): string {
  const cfg = { ...DEFAULT_EMAIL_DESIGN, ...getStoredDesignConfig(), ...design };
  const loginUrl = params.loginUrl || getOfficialLoginUrl();
  const displayRol = params.rolAsignado || params.rolNombre || 'Socorrista';

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${params.asunto}</title>
  <style>
    body { font-family: ${cfg.fontBody}; background-color: #f3f4f6; margin: 0; padding: 24px 12px; color: #1f2937; -webkit-font-smoothing: antialiased; }
    .container { max-width: 620px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.08), 0 8px 10px -6px rgba(0, 0, 0, 0.04); border: 1px solid #e5e7eb; }
    .header { background: ${cfg.headerColor}; color: ${cfg.headerTextColor}; padding: 34px 24px; text-align: center; }
    .header-logo { max-height: 56px; width: auto; margin-bottom: 12px; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.15)); }
    .header-badge { display: inline-block; background-color: rgba(255,255,255,0.22); color: ${cfg.headerTextColor}; padding: 4px 14px; border-radius: 9999px; font-size: 11px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; margin-bottom: 12px; }
    .header h1 { font-family: ${cfg.fontTitle}; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px; }
    .header p { margin: 8px 0 0; font-size: 14px; opacity: 0.95; font-weight: 500; }
    .content { padding: 32px 28px; }
    .greeting { font-family: ${cfg.fontTitle}; font-size: 18px; font-weight: 800; color: #111827; margin-bottom: 12px; }
    .message { font-size: 14px; line-height: 1.65; color: #4b5563; margin-bottom: 24px; }
    .card-details { background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin-bottom: 24px; }
    .detail-row { display: flex; justify-content: space-between; padding: 9px 0; border-bottom: 1px solid #edf2f7; font-size: 13px; }
    .detail-row:last-child { border-bottom: none; }
    .detail-label { color: #64748b; font-weight: 600; }
    .detail-value { color: #0f172a; font-weight: 700; text-align: right; }
    .status-badge { display: inline-block; background-color: #dcfce7; color: #166534; padding: 3px 10px; border-radius: 6px; font-weight: 800; font-size: 11px; }
    .cta-box { text-align: center; margin: 32px 0 20px; }
    .btn-action { display: inline-block; background-color: ${cfg.headerColor}; color: #ffffff !important; text-decoration: none; padding: 14px 34px; border-radius: 10px; font-size: 14px; font-weight: 700; box-shadow: 0 4px 14px rgba(0,0,0,0.18); font-family: ${cfg.fontTitle}; }
    .footer { background-color: ${cfg.footerColor}; color: ${cfg.footerTextColor}; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 12px; line-height: 1.6; }
    .footer-noreply { background: #fee2e2; border: 1px solid #fca5a5; color: #991b1b; padding: 10px 14px; border-radius: 8px; font-weight: 700; font-size: 11px; margin-bottom: 14px; display: inline-block; }
    .footer-logo { font-weight: 800; color: #1f2937; font-size: 13px; margin-bottom: 4px; font-family: ${cfg.fontTitle}; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      ${cfg.mostrarLogo && cfg.logoUrl ? `<img src="${cfg.logoUrl}" alt="Cruz Verde Salvadoreña" class="header-logo" />` : ''}
      <div><span class="header-badge">Sistema Institucional</span></div>
      <h1>Cruz Verde Salvadoreña</h1>
      <p>Notificación Oficial de Aprobación de Cuenta</p>
    </div>
    
    <div class="content">
      <div class="greeting">¡Hola, ${params.destinatarioNombre}! 👋</div>
      <div class="message">
        Nos complace informarte que tu solicitud de registro en el <strong>Sistema Interno de Cruz Verde Salvadoreña</strong> ha sido verificada y <strong>APROBADA</strong> por la administración.
      </div>

      <div class="card-details">
        <div style="font-weight: 800; font-size: 12px; text-transform: uppercase; color: ${cfg.headerColor}; margin-bottom: 14px; letter-spacing: 0.5px;">Resumen de cuenta autorizada</div>
        <div class="detail-row">
          <span class="detail-label">Usuario / Correo:</span>
          <span class="detail-value">${params.destinatarioCorreo}</span>
        </div>
        ${params.seccionalNombre ? `
        <div class="detail-row">
          <span class="detail-label">Seccional asignada:</span>
          <span class="detail-value">${params.seccionalNombre}</span>
        </div>` : ''}
        <div class="detail-row">
          <span class="detail-label">Rol asignado:</span>
          <span class="detail-value" style="text-transform: uppercase;">${displayRol}</span>
        </div>
        <div class="detail-row">
          <span class="detail-label">Estado de la cuenta:</span>
          <span class="detail-value"><span class="status-badge">ACTIVO / HABILITADO</span></span>
        </div>
      </div>

      <p class="message">
        A partir de este momento tienes acceso al portal con las credenciales que ingresaste en tu registro. Puedes acceder haciendo clic en el siguiente enlace:
      </p>

      <div class="cta-box">
        <a href="${loginUrl}" class="btn-action" target="_blank">Ingresar al Sistema Ahora</a>
      </div>
    </div>

    <div class="footer">
      <div class="footer-noreply">
        🚫 CORREO DE SÓLO ENVÍO (NO-REPLY) — NO RESPONDER A ESTE MENSAJE
      </div>
      <div class="footer-logo">Cruz Verde Salvadoreña</div>
      <p style="margin: 6px 0; font-size: 11px;">${cfg.leyendaNoReply}</p>
      <p style="margin: 8px 0 0; font-size: 11px; opacity: 0.85;">
        Remitente: <strong>${params.remitenteNombre}</strong> &lt;${params.remitenteCorreo}&gt;<br>
        Consultas técnicas: ${cfg.telefonoContacto}
      </p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * 2. Genera el correo de Contraseña Temporal
 */
export function generarHtmlCorreoPasswordTemporal(params: EmailTemplateParams, design?: EmailDesignConfig): string {
  const cfg = { ...DEFAULT_EMAIL_DESIGN, ...getStoredDesignConfig(), ...design };
  const loginUrl = params.loginUrl || getOfficialLoginUrl();

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${params.asunto}</title>
  <style>
    body { font-family: ${cfg.fontBody}; background-color: #f3f4f6; margin: 0; padding: 24px 12px; color: #1f2937; }
    .container { max-width: 620px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.08); border: 1px solid #e5e7eb; }
    .header { background: ${cfg.headerColor}; color: ${cfg.headerTextColor}; padding: 34px 24px; text-align: center; }
    .header-logo { max-height: 54px; width: auto; margin-bottom: 12px; }
    .header-badge { display: inline-block; background-color: rgba(255,255,255,0.22); color: ${cfg.headerTextColor}; padding: 4px 14px; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; margin-bottom: 12px; }
    .header h1 { font-family: ${cfg.fontTitle}; margin: 0; font-size: 24px; font-weight: 800; }
    .header p { margin: 8px 0 0; font-size: 14px; opacity: 0.95; }
    .content { padding: 32px 28px; }
    .greeting { font-family: ${cfg.fontTitle}; font-size: 18px; font-weight: 800; color: #111827; margin-bottom: 12px; }
    .message { font-size: 14px; line-height: 1.65; color: #4b5563; margin-bottom: 24px; }
    .temp-pass-box { background: #f0fdf4; border: 2px dashed ${cfg.headerColor}; border-radius: 12px; padding: 22px; text-align: center; margin: 24px 0; }
    .temp-pass-label { font-size: 11px; text-transform: uppercase; font-weight: 800; color: ${cfg.headerColor}; margin-bottom: 8px; letter-spacing: 0.5px; }
    .temp-pass-code { font-family: monospace; font-size: 26px; font-weight: 900; color: #111827; letter-spacing: 3px; }
    .warning-box { background-color: #fffbeb; border-left: 4px solid #f59e0b; padding: 14px; border-radius: 6px; font-size: 13px; color: #92400e; margin-bottom: 24px; line-height: 1.5; }
    .cta-box { text-align: center; margin: 28px 0 16px; }
    .btn-action { display: inline-block; background-color: ${cfg.headerColor}; color: #ffffff !important; text-decoration: none; padding: 14px 34px; border-radius: 10px; font-size: 14px; font-weight: 700; font-family: ${cfg.fontTitle}; }
    .footer { background-color: ${cfg.footerColor}; color: ${cfg.footerTextColor}; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 12px; line-height: 1.6; }
    .footer-noreply { background: #fee2e2; border: 1px solid #fca5a5; color: #991b1b; padding: 10px 14px; border-radius: 8px; font-weight: 700; font-size: 11px; margin-bottom: 14px; display: inline-block; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      ${cfg.mostrarLogo && cfg.logoUrl ? `<img src="${cfg.logoUrl}" alt="Cruz Verde Salvadoreña" class="header-logo" />` : ''}
      <div><span class="header-badge">Seguridad y Acceso</span></div>
      <h1>Cruz Verde Salvadoreña</h1>
      <p>Restablecimiento de Credenciales de Acceso</p>
    </div>
    
    <div class="content">
      <div class="greeting">Hola, ${params.destinatarioNombre}</div>
      <div class="message">
        Se ha emitido una <strong>clave temporal de acceso</strong> para ingresar a tu cuenta en el Sistema Institucional de Cruz Verde Salvadoreña.
      </div>

      <div class="temp-pass-box">
        <div class="temp-pass-label">Tu Clave Temporal Asignada:</div>
        <div class="temp-pass-code">${params.temporalPassword || 'CVS-9K42L'}</div>
      </div>

      <div class="warning-box">
        <strong>⚠️ Medida de Seguridad Institucional:</strong> Al iniciar sesión con esta clave temporal, el sistema te solicitará obligatoriamente ingresar una contraseña nueva personal.
      </div>

      <div class="cta-box">
        <a href="${loginUrl}" class="btn-action" target="_blank">Iniciar Sesión y Cambiar Clave</a>
      </div>
    </div>

    <div class="footer">
      <div class="footer-noreply">
        🚫 CORREO DE SÓLO ENVÍO (NO-REPLY) — NO RESPONDER A ESTE MENSAJE
      </div>
      <p style="margin: 6px 0; font-size: 11px;">${cfg.leyendaNoReply}</p>
      <p style="margin: 8px 0 0; font-size: 11px; opacity: 0.85;">
        Remitente: <strong>${params.remitenteNombre}</strong> &lt;${params.remitenteCorreo}&gt;
      </p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * 2B. Generadores en TEXTO PLANO PURO (sin diseño ni interfaz HTML)
 * Para creación de usuarios, confirmación/aprobación y cambio/restablecimiento de contraseña.
 */
export function generarTextoCorreoCreacionUsuario(params: {
  remitenteNombre: string;
  remitenteCorreo: string;
  destinatarioCorreo: string;
  destinatarioNombre: string;
  rolAsignado?: string;
  temporalPassword?: string;
  requiereCambioPassword?: boolean;
  seccionalNombre?: string;
  cuentaConfirmada?: boolean;
  confirmUrl?: string;
  loginUrl?: string;
}): string {
  const loginUrl = params.loginUrl || getOfficialLoginUrl();
  const lines: string[] = [
    'CRUZ VERDE SALVADORENA - SISTEMA INSTITUCIONAL',
    'NOTIFICACION DE CREACION Y CONFIRMACION DE CUENTA',
    '',
    `Hola, ${params.destinatarioNombre || params.destinatarioCorreo}:`,
    '',
    'Se ha creado tu cuenta de acceso en el Sistema Interno de Cruz Verde Salvadorena.',
    '',
    'DATOS DE ACCESO:',
    `- Nombre de usuario: ${params.destinatarioNombre || params.destinatarioCorreo}`,
    `- Correo electronico: ${params.destinatarioCorreo}`,
    `- Rol asignado: ${(params.rolAsignado || 'socorrista').toUpperCase()}`,
  ];

  if (params.seccionalNombre) {
    lines.push(`- Seccional: ${params.seccionalNombre}`);
  }
  if (params.temporalPassword) {
    lines.push(`- Contrasena asignada: ${params.temporalPassword}`);
  }
  if (params.cuentaConfirmada) {
    lines.push('- Estado del correo: Confirmado y listo para ingresar');
  } else if (params.confirmUrl) {
    lines.push('- Estado del correo: Pendiente de confirmacion');
    lines.push('');
    lines.push('PARA CONFIRMAR TU CORREO Y ACTIVAR TU INGRESO, ABRE ESTE ENLACE:');
    lines.push(params.confirmUrl);
  } else {
    lines.push('- Estado del correo: Si recibes un enlace de confirmacion de acceso, abrelo antes de iniciar sesion.');
  }
  if (params.requiereCambioPassword) {
    lines.push('');
    lines.push('IMPORTANTE: Por seguridad, al iniciar sesion por primera vez el sistema te solicitara cambiar tu contrasena.');
  }

  lines.push('');
  lines.push(`Enlace de acceso al sistema: ${loginUrl}`);
  lines.push('');
  lines.push('---');
  lines.push(`Enviado por: ${params.remitenteNombre} <${params.remitenteCorreo}>`);
  lines.push('Correo automatico de solo envio (No responder a este mensaje).');

  return lines.join('\n');
}

export function generarTextoCorreoConfirmacionEnlace(params: {
  remitenteNombre: string;
  remitenteCorreo: string;
  destinatarioCorreo: string;
  destinatarioNombre?: string;
  confirmUrl: string;
}): string {
  const lines: string[] = [
    'CRUZ VERDE SALVADORENA - SISTEMA INSTITUCIONAL',
    'CONFIRMACION DE CORREO ELECTRONICO',
    '',
    `Hola, ${params.destinatarioNombre || params.destinatarioCorreo}:`,
    '',
    'Para confirmar tu direccion de correo electronico y habilitar tu acceso al Sistema Institucional, abre el siguiente enlace:',
    '',
    params.confirmUrl,
    '',
    'Este enlace tiene una validez de 48 horas.',
    '',
    '---',
    `Enviado por: ${params.remitenteNombre} <${params.remitenteCorreo}>`,
    'Correo automatico de solo envio (No responder a este mensaje).',
  ];
  return lines.join('\n');
}

export function generarTextoCorreoAprobacion(params: EmailTemplateParams): string {
  const loginUrl = params.loginUrl || getOfficialLoginUrl();
  const displayRol = (params.rolAsignado || params.rolNombre || 'socorrista').toUpperCase();
  const lines: string[] = [
    'CRUZ VERDE SALVADORENA - SISTEMA INSTITUCIONAL',
    'CONFIRMACION Y APROBACION DE CUENTA',
    '',
    `Hola, ${params.destinatarioNombre || params.destinatarioCorreo}:`,
    '',
    'Tu cuenta en el Sistema Interno de Cruz Verde Salvadorena ha sido verificada y aprobada por la administracion.',
    '',
    'RESUMEN DE CUENTA:',
    `- Usuario / Correo: ${params.destinatarioCorreo}`,
    `- Rol asignado: ${displayRol}`,
    ...(params.seccionalNombre ? [`- Seccional asignada: ${params.seccionalNombre}`] : []),
    ...(params.temporalPassword ? [`- Contrasena temporal asignada: ${params.temporalPassword}`] : []),
    '- Estado: ACTIVO / HABILITADO',
    ...(params.temporalPassword ? ['', 'Al iniciar sesion con esta clave temporal, el sistema te solicitara crear tu contrasena personal.'] : []),
    '',
    `Puedes iniciar sesion en: ${loginUrl}`,
    '',
    '---',
    `Enviado por: ${params.remitenteNombre} <${params.remitenteCorreo}>`,
    'Correo automatico de solo envio (No responder a este mensaje).',
  ];
  return lines.join('\n');
}

export function generarTextoCorreoPasswordTemporal(params: EmailTemplateParams): string {
  const loginUrl = params.loginUrl || getOfficialLoginUrl();
  const lines: string[] = [
    'CRUZ VERDE SALVADORENA - SISTEMA INSTITUCIONAL',
    'RESTABLECIMIENTO DE CONTRASENA',
    '',
    `Hola, ${params.destinatarioNombre || params.destinatarioCorreo}:`,
    '',
    'Se ha generado una clave temporal para ingresar a tu cuenta en el Sistema Institucional:',
    '',
    `CLAVE TEMPORAL: ${params.temporalPassword || 'CVS-9K42L'}`,
    '',
    'Al iniciar sesion con esta clave, el sistema te solicitara crear una nueva contrasena personal.',
    '',
    `Ingresa aqui: ${loginUrl}`,
    '',
    'Si no solicitaste este cambio, informa de inmediato a la administracion.',
    '',
    '---',
    `Enviado por: ${params.remitenteNombre} <${params.remitenteCorreo}>`,
    'Correo automatico de solo envio (No responder a este mensaje).',
  ];
  return lines.join('\n');
}

export function generarTextoCorreoCambioPassword(params: {
  remitenteNombre: string;
  remitenteCorreo: string;
  destinatarioCorreo: string;
  destinatarioNombre?: string;
  loginUrl?: string;
  fechaCambio?: string;
}): string {
  const loginUrl = params.loginUrl || getOfficialLoginUrl();
  const fecha = params.fechaCambio || formatFechaHoraSV(new Date());
  const lines: string[] = [
    'CRUZ VERDE SALVADORENA - SISTEMA INSTITUCIONAL',
    'CONFIRMACION DE CAMBIO DE CONTRASENA',
    '',
    `Hola, ${params.destinatarioNombre || params.destinatarioCorreo}:`,
    '',
    'Te confirmamos que la contrasena de tu cuenta ha sido actualizada correctamente.',
    '',
    `- Correo: ${params.destinatarioCorreo}`,
    `- Fecha y hora: ${fecha}`,
    '',
    `Acceso al sistema: ${loginUrl}`,
    '',
    'Si tu no realizaste este cambio, comunicate de inmediato con el administrador del sistema.',
    '',
    '---',
    `Enviado por: ${params.remitenteNombre} <${params.remitenteCorreo}>`,
    'Correo automatico de solo envio (No responder a este mensaje).',
  ];
  return lines.join('\n');
}


function sanitizeHttpUrl(rawUrl: unknown, fallback = ''): string {
  const val = String(rawUrl ?? '').trim();
  if (!val) return fallback;
  if (/^https?:\/\//i.test(val) || val.startsWith('/')) {
    return val;
  }
  return fallback;
}

/**
 * 3. Genera el correo para Solicitudes de Mantenimiento
 * Replica el formato institucional de Solicitud de Combustible:
 * - Hora exacta de solicitud (El Salvador)
 * - Registro de aprobación, finalización y tabla de cambios de estado
 * - Solo incluye los campos habilitados en el formulario (oculta costo, proveedor, etc. cuando están desactivados)
 */
export function generarHtmlCorreoCompra(
  paramsOrUnified: any,
  datosArg?: DatosSolicitudCompra,
  design?: EmailDesignConfig
): string {
  const stored = getStoredDesignConfig();
  const cfg = { ...DEFAULT_EMAIL_DESIGN, ...stored, ...design };

  let p: any;
  let d: any;

  if (datosArg) {
    p = paramsOrUnified || {};
    d = datosArg;
  } else {
    d = paramsOrUnified || {};
    p = {
      remitenteNombre: 'Cruz Verde Salvadoreña (No Responder)',
      remitenteCorreo: 'notificaciones@cruzverdesv.org',
      asunto:
        d.asunto ||
        `Solicitud de Mantenimiento: ${d.folio || d.numeroSolicitud || 'SC-CVS'} - ${d.seccional || ''}`,
    };
  }

  const codigo = String(d.numeroSolicitud || d.folio || 'SC-CVS');
  const pdfName = String(d.nombreArchivoPdf || `Solicitud_Mantenimiento_${codigo}.pdf`);
  const pdfUrl = sanitizeHttpUrl(d.pdfUrl || getOfficialSolicitudPdfUrl('compra', codigo), '#');
  const asuntoStr = String(p.asunto || `Solicitud de Mantenimiento: ${codigo}`);

  const resolvedLogoUrl = sanitizeHttpUrl(
    resolveBestEmailLogoUrl(design?.logoUrl || d.logoUrl, stored.logoUrl),
    DEFAULT_EMAIL_DESIGN.logoUrl
  );
  const showLogo = cfg.mostrarLogo !== false && Boolean(resolvedLogoUrl);
  const subtituloSecundario = String(d.subtituloSecundario || 'Documento Oficial Administrativo');

  const fechaHoraSv = d.fechaEnvio
    ? `${String(d.fechaEnvio)} (Hora de El Salvador)`
    : d.fecha && d.horaSolicitud
      ? `${String(d.fecha)} · ${String(d.horaSolicitud)} (Hora de El Salvador)`
      : `${String(d.fecha || formatFechaHoraSV(new Date()))} (Hora de El Salvador)`;

  // Reglas estrictas de visibilidad: solo mostrar si están activos en configuración
  const showCosto = d.mostrarCosto !== false;
  const showProveedor = d.mostrarProveedor !== false;
  const showVehiculo = d.mostrarVehiculo !== false;
  const showUrgencia = d.mostrarUrgencia !== false;
  const showCargo = d.mostrarCargo !== false;
  const showCotizaciones = d.mostrarCotizaciones !== false;
  const showHistorial = d.mostrarHistorialEstados !== false;

  const seccionalStr = String(d.seccional || d.seccionalNombre || 'Cruz Verde');
  const solicitanteStr = String(d.solicitante || d.solicitado_por || d.director || 'Solicitante');
  const directorStr = String(d.director || '').trim();
  const subdirectorStr = String(d.subdirector || '').trim();
  const cargoStr = String(d.cargoSolicitante || d.cargo || '').trim();
  const tipoStr = String(d.tipo || d.tipoSolicitud || 'Mantenimiento General');
  const estadoStr = String(d.estado || 'Pendiente');
  const urgenciaStr = String(d.urgencia || d.prioridad || '').trim();

  const vehiculoStr =
    d.vehiculoOEquipo ||
    (d.esParaVehiculo && (d.vehiculoPlaca || d.vehiculoDescripcion)
      ? [d.vehiculoPlaca ? `Placa ${d.vehiculoPlaca}` : '', d.vehiculoDescripcion || ''].filter(Boolean).join(' — ')
      : '');

  const proveedorStr = String(d.proveedorSugerido || '').trim();
  const montoNum =
    d.totalEstimado !== undefined && d.totalEstimado !== null && d.totalEstimado !== ''
      ? Number(d.totalEstimado)
      : d.montoEstimado !== undefined && d.montoEstimado !== null && d.montoEstimado !== ''
        ? Number(d.montoEstimado)
        : null;
  const costoDisplay =
    montoNum !== null && !Number.isNaN(montoNum) && montoNum > 0
      ? `$${montoNum.toFixed(2)} USD`
      : montoNum === 0 && d.montoEstimado !== null && d.montoEstimado !== undefined
        ? '$0.00 USD'
        : 'Por cotizar';

  const cotizacionesCount = Number(d.cotizacionesCount || 0);
  const justificacionStr = String(d.justificacion || d.descripcion || 'Sin detalle ingresado.');

  const fechaAprobacionTexto = d.fechaAprobacionTexto ? String(d.fechaAprobacionTexto) : null;
  const aprobadoPor = d.aprobadoPor ? String(d.aprobadoPor) : null;
  const fechaFinalizacionTexto = d.fechaFinalizacionTexto ? String(d.fechaFinalizacionTexto) : null;
  const finalizadoPor = d.finalizadoPor ? String(d.finalizadoPor) : null;

  const historialArr = Array.isArray(d.historialEstados) ? d.historialEstados : [];
  const historialRowsHtml = historialArr
    .map((h: any, idx: number) => {
      const transicion = h.estado_anterior
        ? `${escapeHtmlSafe(h.estado_anterior)} → ${escapeHtmlSafe(h.estado_nuevo)}`
        : escapeHtmlSafe(h.estado_nuevo);
      const fechaTxt = escapeHtmlSafe(formatFechaHoraSV(h.fecha));
      const usuarioTxt = escapeHtmlSafe(h.usuario_nombre || 'Sistema');
      const comentarioTxt = escapeHtmlSafe(h.comentario || '—');
      return `
        <tr style="border-bottom: 1px solid #f1f5f9; ${idx % 2 === 1 ? 'background-color: #f8fafc;' : ''}">
          <td style="padding: 8px 10px; font-size: 11px; color: #334155; font-family: monospace; white-space: nowrap;">${fechaTxt}</td>
          <td style="padding: 8px 10px; font-size: 12px; color: #0f172a; font-weight: 700;">${transicion}</td>
          <td style="padding: 8px 10px; font-size: 12px; color: #334155;">${usuarioTxt}</td>
          <td style="padding: 8px 10px; font-size: 11px; color: #64748b;">${comentarioTxt}</td>
        </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtmlSafe(asuntoStr)}</title>
  <style>
    body { font-family: ${cfg.fontBody}; background-color: #f3f4f6; margin: 0; padding: 24px 12px; color: #1f2937; }
    .container { max-width: 650px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.08); border: 1px solid #e5e7eb; }
    .header { background: ${cfg.headerColor}; color: ${cfg.headerTextColor}; padding: 32px 24px; text-align: center; }
    .header-logo { max-height: 68px; width: auto; margin: 0 auto 12px auto; display: block; background: rgba(255,255,255,0.96); padding: 6px; border-radius: 12px; }
    .header-badge { display: inline-block; background-color: rgba(255,255,255,0.22); color: ${cfg.headerTextColor}; padding: 4px 14px; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; margin-bottom: 10px; }
    .header h1 { font-family: ${cfg.fontTitle}; margin: 0; font-size: 22px; font-weight: 800; letter-spacing: 0.4px; }
    .header h2 { font-family: ${cfg.fontTitle}; margin: 6px 0 0; font-size: 15px; font-weight: 700; opacity: 0.96; text-transform: uppercase; }
    .header p { margin: 4px 0 0; font-size: 12px; opacity: 0.9; }
    .content { padding: 28px; }
    .section-title { font-family: ${cfg.fontTitle}; font-size: 13px; font-weight: 800; text-transform: uppercase; color: ${cfg.headerColor}; margin: 20px 0 10px; letter-spacing: 0.5px; }
    .grid-table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 13px; }
    .grid-table td { padding: 9px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    .grid-label { color: #64748b; font-weight: 600; width: 42%; }
    .grid-value { color: #0f172a; font-weight: 700; width: 58%; }
    .milestone-box { width: 100%; border-collapse: separate; border-spacing: 8px 0; margin: 12px -8px 18px -8px; }
    .milestone-cell { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; vertical-align: top; width: 33.33%; }
    .footer { background-color: ${cfg.footerColor}; color: ${cfg.footerTextColor}; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 12px; line-height: 1.6; }
    .footer-noreply { background: #fee2e2; border: 1px solid #fca5a5; color: #991b1b; padding: 10px 14px; border-radius: 8px; font-weight: 700; font-size: 11px; margin-bottom: 14px; display: inline-block; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      ${showLogo ? `<img src="${escapeHtmlSafe(resolvedLogoUrl)}" alt="Cruz Verde Salvadoreña" class="header-logo" />` : ''}
      <div><span class="header-badge">Departamento Administrativo</span></div>
      <h1>CRUZ VERDE SALVADOREÑA</h1>
      <h2>Solicitud de Mantenimiento</h2>
      <p>${escapeHtmlSafe(subtituloSecundario)}</p>
    </div>

    <div class="content">
      <table style="width: 100%; border-bottom: 2px solid #f1f5f9; padding-bottom: 12px; margin-bottom: 16px; border-collapse: collapse;">
        <tr>
          <td style="padding-bottom: 12px;">
            <span style="font-size: 11px; color: #64748b; font-weight: 700; text-transform: uppercase;">Folio de Solicitud:</span>
            <div style="font-size: 18px; font-weight: 900; color: #0f172a; font-family: monospace;">${escapeHtmlSafe(codigo)}</div>
          </td>
          <td style="text-align: right; padding-bottom: 12px;">
            <span style="font-size: 11px; color: #64748b; font-weight: 700; text-transform: uppercase;">Hora de Solicitud:</span>
            <div style="font-size: 13px; font-weight: 700; color: #334155;">${escapeHtmlSafe(fechaHoraSv)}</div>
          </td>
        </tr>
      </table>

      <!-- Resumen de Estado, Aprobación y Finalización -->
      <table class="milestone-box">
        <tr>
          <td class="milestone-cell">
            <div style="font-size: 10px; font-weight: 800; color: #475569; text-transform: uppercase;">Estado Actual</div>
            <div style="font-size: 13px; font-weight: 900; color: #0f172a; margin-top: 4px;">${escapeHtmlSafe(estadoStr)}</div>
          </td>
          <td class="milestone-cell" style="background: #eff6ff; border-color: #bfdbfe;">
            <div style="font-size: 10px; font-weight: 800; color: #1d4ed8; text-transform: uppercase;">Registro de Aprobado</div>
            <div style="font-size: 11px; font-weight: 800; color: #0f172a; margin-top: 4px; font-family: monospace;">${escapeHtmlSafe(fechaAprobacionTexto || 'Pendiente')}</div>
            ${aprobadoPor ? `<div style="font-size: 10px; color: #1e40af; margin-top: 2px;">Por: ${escapeHtmlSafe(aprobadoPor)}</div>` : ''}
          </td>
          <td class="milestone-cell" style="background: #ecfdf5; border-color: #a7f3d0;">
            <div style="font-size: 10px; font-weight: 800; color: #047857; text-transform: uppercase;">Registro de Finalizado</div>
            <div style="font-size: 11px; font-weight: 800; color: #064e3b; margin-top: 4px; font-family: monospace;">${escapeHtmlSafe(fechaFinalizacionTexto || 'Pendiente')}</div>
            ${finalizadoPor ? `<div style="font-size: 10px; color: #065f46; margin-top: 2px;">Por: ${escapeHtmlSafe(finalizadoPor)}</div>` : ''}
          </td>
        </tr>
      </table>

      <div class="section-title">1. Datos de la Solicitud</div>
      <table class="grid-table">
        <tr>
          <td class="grid-label">Seccional:</td>
          <td class="grid-value">${escapeHtmlSafe(seccionalStr)}</td>
        </tr>
        ${directorStr ? `
        <tr>
          <td class="grid-label">Director(a) Aval:</td>
          <td class="grid-value">${escapeHtmlSafe(directorStr)}</td>
        </tr>` : ''}
        ${subdirectorStr ? `
        <tr>
          <td class="grid-label">Subdirector(a):</td>
          <td class="grid-value">${escapeHtmlSafe(subdirectorStr)}</td>
        </tr>` : ''}
        <tr>
          <td class="grid-label">Solicitante:</td>
          <td class="grid-value">${escapeHtmlSafe(solicitanteStr)}</td>
        </tr>
        ${showCargo && cargoStr ? `
        <tr>
          <td class="grid-label">Cargo:</td>
          <td class="grid-value">${escapeHtmlSafe(cargoStr)}</td>
        </tr>` : ''}
        <tr>
          <td class="grid-label">Tipo de Solicitud:</td>
          <td class="grid-value">${escapeHtmlSafe(tipoStr)}</td>
        </tr>
        ${showUrgencia && urgenciaStr ? `
        <tr>
          <td class="grid-label">Prioridad:</td>
          <td class="grid-value">${escapeHtmlSafe(urgenciaStr)}</td>
        </tr>` : ''}
        ${showVehiculo && vehiculoStr ? `
        <tr>
          <td class="grid-label">Vehículo / Unidad:</td>
          <td class="grid-value">${escapeHtmlSafe(vehiculoStr)}</td>
        </tr>` : ''}
        ${showCosto ? `
        <tr>
          <td class="grid-label">Costo Estimado:</td>
          <td class="grid-value" style="color: #047857;">${escapeHtmlSafe(costoDisplay)}</td>
        </tr>` : ''}
        ${showProveedor && proveedorStr ? `
        <tr>
          <td class="grid-label">Proveedor o Taller Sugerido:</td>
          <td class="grid-value">${escapeHtmlSafe(proveedorStr)}</td>
        </tr>` : ''}
        ${showCotizaciones && cotizacionesCount > 0 ? `
        <tr>
          <td class="grid-label">Cotizaciones Adjuntas:</td>
          <td class="grid-value">${escapeHtmlSafe(String(cotizacionesCount))} archivo(s) de respaldo</td>
        </tr>` : ''}
      </table>

      <div class="section-title">2. Descripción del Mantenimiento</div>
      <div style="background-color: #f8fafc; border-left: 4px solid ${cfg.headerColor}; padding: 14px; border-radius: 6px; font-size: 13px; color: #334155; line-height: 1.55; margin-bottom: 20px; white-space: pre-wrap;">${escapeHtmlSafe(justificacionStr)}</div>

      ${showHistorial && historialArr.length > 0 ? `
      <div class="section-title">3. Historial de Cambios de Estado</div>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
        <thead>
          <tr style="background-color: #f1f5f9; color: #475569; font-size: 10px; text-transform: uppercase; font-weight: 700;">
            <th style="padding: 8px 10px; text-align: left;">Fecha y Hora (SV)</th>
            <th style="padding: 8px 10px; text-align: left;">Estado</th>
            <th style="padding: 8px 10px; text-align: left;">Responsable</th>
            <th style="padding: 8px 10px; text-align: left;">Observación</th>
          </tr>
        </thead>
        <tbody>
          ${historialRowsHtml}
        </tbody>
      </table>` : ''}

      <!-- Documento PDF Oficial -->
      <div class="section-title">${showHistorial && historialArr.length > 0 ? '4.' : '3.'} Documento Oficial PDF</div>
      <table style="width: 100%; background-color: #f8fafc; border: 2px solid #cbd5e1; border-radius: 12px; margin: 14px 0 12px 0; border-collapse: separate; padding: 16px;">
        <tr>
          <td style="width: 52px; vertical-align: middle;">
            <div style="width: 48px; height: 48px; background-color: #fee2e2; border-radius: 10px; text-align: center; line-height: 48px; font-weight: 900; color: #dc2626; font-size: 15px; border: 1px solid #fca5a5;">PDF</div>
          </td>
          <td style="padding-left: 14px; vertical-align: middle;">
            <div style="font-weight: 800; font-size: 15px; color: #0f172a; margin-bottom: 3px;">${escapeHtmlSafe(pdfName)}</div>
            <div style="font-size: 12px; color: #64748b; font-weight: 500;">Documento Oficial Administrativo de Solicitud de Mantenimiento</div>
          </td>
        </tr>
        <tr>
          <td colspan="2" style="padding-top: 14px; text-align: center;">
            <a href="${escapeHtmlSafe(pdfUrl)}" target="_blank" style="display: block; background-color: ${cfg.headerColor || '#008f39'}; color: #ffffff; padding: 12px 20px; border-radius: 8px; font-weight: 800; font-size: 14px; text-decoration: none; text-align: center;">
              📄 ABRIR Y DESCARGAR DOCUMENTO OFICIAL EN PDF
            </a>
          </td>
        </tr>
      </table>
      <div style="background-color: #f1f5f9; padding: 12px 16px; border-radius: 8px; font-size: 12px; color: #334155; margin-bottom: 20px; border-left: 4px solid ${cfg.headerColor || '#008f39'};">
        <strong>Enlace directo al documento oficial:</strong><br>
        <a href="${escapeHtmlSafe(pdfUrl)}" target="_blank" style="color: #0284c7; word-break: break-all; font-weight: 600; text-decoration: underline;">${escapeHtmlSafe(pdfUrl)}</a>
      </div>
    </div>

    <div class="footer">
      <div class="footer-noreply">
        🚫 CORREO DE SÓLO ENVÍO (NO-REPLY) — NO RESPONDER A ESTE MENSAJE
      </div>
      <p style="margin: 6px 0; font-size: 11px;">${escapeHtmlSafe(cfg.leyendaNoReply)}</p>
      <p style="margin: 8px 0 0; font-size: 11px; opacity: 0.85;">
        Remitente: <strong>${escapeHtmlSafe(p.remitenteNombre)}</strong> &lt;${escapeHtmlSafe(p.remitenteCorreo)}&gt;<br>
        Departamento Administrativo: ${escapeHtmlSafe(cfg.telefonoContacto)}
      </p>
    </div>
  </div>
</body>
</html>`;
}

function escapeHtmlSafe(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveBestEmailLogoUrl(explicitLogo?: string, storedDesignLogo?: string): string {
  const candidates = [explicitLogo, storedDesignLogo];
  if (typeof window !== 'undefined') {
    try {
      const rawComb = localStorage.getItem('cruz_verde_combustible_config');
      if (rawComb) {
        const parsed = JSON.parse(rawComb);
        if (parsed?.pdfLogoHeaderUrl) candidates.push(parsed.pdfLogoHeaderUrl);
      }
    } catch {}
  }
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim() && c.trim() !== 'null' && c.trim() !== 'undefined') {
      return c.trim();
    }
  }
  return DEFAULT_EMAIL_DESIGN.logoUrl;
}

/**
 * 4. Genera el correo para Solicitudes de Combustible
 * Incluye el logo configurado, actividad, estado de liquidación, campos opcionales activos y enlace al PDF oficial.
 */
export function generarHtmlCorreoCombustible(
  paramsOrUnified: any, 
  datosArg?: DatosSolicitudCombustible, 
  design?: EmailDesignConfig
): string {
  const stored = getStoredDesignConfig();
  const cfg = { ...DEFAULT_EMAIL_DESIGN, ...stored, ...design };
  
  let p: any;
  let d: any;

  if (datosArg) {
    p = paramsOrUnified || {};
    d = datosArg;
  } else {
    // Modo unificado (un solo objeto con todos los datos)
    d = paramsOrUnified || {};
    p = {
      remitenteNombre: 'Cruz Verde Salvadoreña (No Responder)',
      remitenteCorreo: 'notificaciones@cruzverdesv.org',
      asunto: d.asunto || `Solicitud de Combustible: ${d.folio || d.codigoSolicitud || 'CVS'} - ${d.seccional || ''}`
    };
  }

  const codigo = d.codigoSolicitud || d.folio || 'COMB-CVS';
  const pdfName = d.nombreArchivoPdf || `Solicitud_Combustible_${codigo}.pdf`;
  const pdfUrl = d.pdfUrl || getOfficialSolicitudPdfUrl('combustible', codigo);
  const asuntoStr = p.asunto || `Solicitud de Combustible: ${codigo}`;
  const datos = d;
  const params = p;

  const resolvedLogoUrl = resolveBestEmailLogoUrl(design?.logoUrl || datos.logoUrl, stored.logoUrl);
  const showLogo = cfg.mostrarLogo !== false && Boolean(resolvedLogoUrl);
  const subtituloSecundario = datos.subtituloSecundario || 'Documento Oficial Administrativo';

  const fechaHoraSv = datos.fechaEnvio
    ? `${datos.fechaEnvio} (Hora de El Salvador)`
    : `${datos.fecha || formatFechaHoraSV(new Date())} (Hora de El Salvador)`;

  const entregoLiq = Boolean(datos.entregoLiquidacionAnterior);
  const motivoNoLiq = !entregoLiq && datos.motivoNoLiquidacion ? String(datos.motivoNoLiquidacion).trim() : '';

  const showVehiculo = Boolean(datos.mostrarVehiculo);
  const showPlaca = Boolean(datos.mostrarPlaca);
  const showGalones = Boolean(datos.mostrarGalones);
  const showTipoGasolina = Boolean(datos.mostrarTipoGasolina);
  const showCantidadDinero = Boolean(datos.mostrarCantidadDinero);

  const vehiculoVal = datos.vehiculo || datos.vehiculoAsignado || '';
  const placaVal = datos.placa || '';
  const galonesVal = datos.galonesSolicitados !== undefined && datos.galonesSolicitados !== null && String(datos.galonesSolicitados).trim() !== ''
    ? String(datos.galonesSolicitados).trim()
    : '';
  const tipoGasVal = datos.tipoCombustible || '';
  const dineroVal = datos.cantidadDinero !== undefined && datos.cantidadDinero !== null && String(datos.cantidadDinero).trim() !== ''
    ? `$${Number(datos.cantidadDinero).toFixed(2)}`
    : '';

  const showFuelHighlight = (showGalones && galonesVal) || (showTipoGasolina && tipoGasVal) || (showCantidadDinero && dineroVal);
  const highlightParts: string[] = [];
  if (showGalones && galonesVal) highlightParts.push(`${escapeHtmlSafe(galonesVal)} Galones`);
  if (showTipoGasolina && tipoGasVal) highlightParts.push(`(${escapeHtmlSafe(tipoGasVal)})`);
  if (showCantidadDinero && dineroVal) highlightParts.push(`Monto: ${escapeHtmlSafe(dineroVal)}`);

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtmlSafe(asuntoStr)}</title>
  <style>
    body { font-family: ${cfg.fontBody}; background-color: #f3f4f6; margin: 0; padding: 24px 12px; color: #1f2937; }
    .container { max-width: 650px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.08); border: 1px solid #e5e7eb; }
    .header { background: ${cfg.headerColor}; color: ${cfg.headerTextColor}; padding: 32px 24px; text-align: center; }
    .header-logo { max-height: 68px; width: auto; margin: 0 auto 12px auto; display: block; background: rgba(255,255,255,0.96); padding: 6px; border-radius: 12px; }
    .header-badge { display: inline-block; background-color: rgba(255,255,255,0.22); color: ${cfg.headerTextColor}; padding: 4px 14px; border-radius: 9999px; font-size: 11px; font-weight: 700; text-transform: uppercase; margin-bottom: 10px; }
    .header h1 { font-family: ${cfg.fontTitle}; margin: 0; font-size: 22px; font-weight: 800; letter-spacing: 0.4px; }
    .header h2 { font-family: ${cfg.fontTitle}; margin: 6px 0 0; font-size: 15px; font-weight: 700; opacity: 0.96; text-transform: uppercase; }
    .header p { margin: 4px 0 0; font-size: 12px; opacity: 0.9; }
    .content { padding: 28px; }
    .section-title { font-family: ${cfg.fontTitle}; font-size: 13px; font-weight: 800; text-transform: uppercase; color: ${cfg.headerColor}; margin: 20px 0 10px; letter-spacing: 0.5px; }
    .grid-table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 13px; }
    .grid-table td { padding: 9px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    .grid-label { color: #64748b; font-weight: 600; width: 42%; }
    .grid-value { color: #0f172a; font-weight: 700; width: 58%; }
    .badge-si { display: inline-block; background: #dcfce7; color: #166534; padding: 3px 10px; border-radius: 9999px; font-weight: 800; font-size: 12px; }
    .badge-no { display: inline-block; background: #fef3c7; color: #92400e; padding: 3px 10px; border-radius: 9999px; font-weight: 800; font-size: 12px; }
    .highlight-card { background-color: #f0fdf4; border: 2px solid #bbf7d0; border-radius: 12px; padding: 16px; margin: 16px 0; }
    .footer { background-color: ${cfg.footerColor}; color: ${cfg.footerTextColor}; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 12px; line-height: 1.6; }
    .footer-noreply { background: #fee2e2; border: 1px solid #fca5a5; color: #991b1b; padding: 10px 14px; border-radius: 8px; font-weight: 700; font-size: 11px; margin-bottom: 14px; display: inline-block; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      ${showLogo ? `<img src="${escapeHtmlSafe(resolvedLogoUrl)}" alt="Cruz Verde Salvadoreña" class="header-logo" />` : ''}
      <div><span class="header-badge">Control de Combustible</span></div>
      <h1>CRUZ VERDE SALVADOREÑA</h1>
      <h2>Solicitud de Combustible</h2>
      <p>${escapeHtmlSafe(subtituloSecundario)}</p>
    </div>

    <div class="content">
      <table style="width: 100%; border-bottom: 2px solid #f1f5f9; padding-bottom: 12px; margin-bottom: 18px; border-collapse: collapse;">
        <tr>
          <td style="padding-bottom: 12px;">
            <span style="font-size: 11px; color: #64748b; font-weight: 700; text-transform: uppercase;">Folio de Solicitud:</span>
            <div style="font-size: 18px; font-weight: 900; color: #0f172a; font-family: monospace;">${escapeHtmlSafe(codigo)}</div>
          </td>
          <td style="text-align: right; padding-bottom: 12px;">
            <span style="font-size: 11px; color: #64748b; font-weight: 700; text-transform: uppercase;">Fecha y Hora de Solicitud:</span>
            <div style="font-size: 13px; font-weight: 700; color: #334155;">${escapeHtmlSafe(fechaHoraSv)}</div>
          </td>
        </tr>
      </table>

      ${showFuelHighlight ? `
      <div class="highlight-card">
        <span style="font-size: 11px; color: #166534; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px;">Detalle de Dotación Solicitada:</span>
        <div style="font-size: 20px; font-weight: 900; color: #14532d; margin-top: 4px;">${highlightParts.join(' · ')}</div>
      </div>` : ''}

      <div class="section-title">1. Datos de la Solicitud</div>
      <table class="grid-table">
        <tr>
          <td class="grid-label">Seccional:</td>
          <td class="grid-value">${escapeHtmlSafe(datos.seccional || datos.seccionalNombre || 'Cruz Verde')}</td>
        </tr>
        ${datos.director ? `
        <tr>
          <td class="grid-label">Director(a) Seccional:</td>
          <td class="grid-value">${escapeHtmlSafe(datos.director)}</td>
        </tr>` : ''}
        ${datos.subdirector ? `
        <tr>
          <td class="grid-label">Subdirector(a) Seccional:</td>
          <td class="grid-value">${escapeHtmlSafe(datos.subdirector)}</td>
        </tr>` : ''}
        <tr>
          <td class="grid-label">Solicitante:</td>
          <td class="grid-value">${escapeHtmlSafe(datos.solicitante || 'Socorrista')}</td>
        </tr>
        ${datos.telefonoSolicitante ? `
        <tr>
          <td class="grid-label">Teléfono del Solicitante:</td>
          <td class="grid-value">${escapeHtmlSafe(datos.telefonoSolicitante)}</td>
        </tr>` : ''}
        ${datos.correoSolicitante ? `
        <tr>
          <td class="grid-label">Correo de la Seccional:</td>
          <td class="grid-value">${escapeHtmlSafe(datos.correoSolicitante)}</td>
        </tr>` : ''}
        <tr>
          <td class="grid-label">Tipo de Actividad:</td>
          <td class="grid-value">${escapeHtmlSafe(datos.actividad || 'No especificada')}</td>
        </tr>
        <tr>
          <td class="grid-label">¿Entregó liquidación del mes anterior?:</td>
          <td class="grid-value">
            <span class="${entregoLiq ? 'badge-si' : 'badge-no'}">${entregoLiq ? 'Sí' : 'No'}</span>
          </td>
        </tr>
        ${!entregoLiq && motivoNoLiq ? `
        <tr>
          <td class="grid-label">Motivo de no entrega de liquidación:</td>
          <td class="grid-value" style="color: #92400e;">${escapeHtmlSafe(motivoNoLiq)}</td>
        </tr>` : ''}
        ${showVehiculo && vehiculoVal ? `
        <tr>
          <td class="grid-label">Vehículo / Unidad:</td>
          <td class="grid-value">${escapeHtmlSafe(vehiculoVal)}</td>
        </tr>` : ''}
        ${showPlaca && placaVal ? `
        <tr>
          <td class="grid-label">Número de Placa:</td>
          <td class="grid-value">${escapeHtmlSafe(placaVal)}</td>
        </tr>` : ''}
        ${showTipoGasolina && tipoGasVal ? `
        <tr>
          <td class="grid-label">Tipo de Gasolina:</td>
          <td class="grid-value">${escapeHtmlSafe(tipoGasVal)}</td>
        </tr>` : ''}
        ${showGalones && galonesVal ? `
        <tr>
          <td class="grid-label">Galones Solicitados:</td>
          <td class="grid-value">${escapeHtmlSafe(galonesVal)} Gl.</td>
        </tr>` : ''}
        ${showCantidadDinero && dineroVal ? `
        <tr>
          <td class="grid-label">Cantidad de Dinero:</td>
          <td class="grid-value">${escapeHtmlSafe(dineroVal)}</td>
        </tr>` : ''}
        ${datos.observaciones ? `
        <tr>
          <td class="grid-label">Observaciones:</td>
          <td class="grid-value" style="font-weight: 500;">${escapeHtmlSafe(datos.observaciones)}</td>
        </tr>` : ''}
      </table>

      <!-- Documento PDF Oficial -->
      <div class="section-title">2. Documento Oficial PDF</div>
      <table style="width: 100%; background-color: #f8fafc; border: 2px solid #cbd5e1; border-radius: 12px; margin: 14px 0 12px 0; border-collapse: separate; padding: 16px;">
        <tr>
          <td style="width: 52px; vertical-align: middle;">
            <div style="width: 48px; height: 48px; background-color: #fee2e2; border-radius: 10px; text-align: center; line-height: 48px; font-weight: 900; color: #dc2626; font-size: 15px; border: 1px solid #fca5a5;">PDF</div>
          </td>
          <td style="padding-left: 14px; vertical-align: middle;">
            <div style="font-weight: 800; font-size: 15px; color: #0f172a; margin-bottom: 3px;">${escapeHtmlSafe(pdfName)}</div>
            <div style="font-size: 12px; color: #64748b; font-weight: 500;">Documento Oficial Administrativo de Solicitud de Combustible</div>
          </td>
        </tr>
        <tr>
          <td colspan="2" style="padding-top: 14px; text-align: center;">
            <a href="${escapeHtmlSafe(pdfUrl)}" target="_blank" style="display: block; background-color: ${cfg.headerColor || '#008f39'}; color: #ffffff; padding: 12px 20px; border-radius: 8px; font-weight: 800; font-size: 14px; text-decoration: none; text-align: center;">
              📄 ABRIR Y DESCARGAR DOCUMENTO OFICIAL EN PDF
            </a>
          </td>
        </tr>
      </table>
      <div style="background-color: #f1f5f9; padding: 12px 16px; border-radius: 8px; font-size: 12px; color: #334155; margin-bottom: 20px; border-left: 4px solid ${cfg.headerColor || '#008f39'};">
        <strong>Enlace directo al documento oficial:</strong><br>
        <a href="${escapeHtmlSafe(pdfUrl)}" target="_blank" style="color: #0284c7; word-break: break-all; font-weight: 600; text-decoration: underline;">${escapeHtmlSafe(pdfUrl)}</a>
      </div>

    </div>

    <div class="footer">
      <div class="footer-noreply">
        🚫 CORREO DE SÓLO ENVÍO (NO-REPLY) — NO RESPONDER A ESTE MENSAJE
      </div>
      <p style="margin: 6px 0; font-size: 11px;">${escapeHtmlSafe(cfg.leyendaNoReply)}</p>
      <p style="margin: 8px 0 0; font-size: 11px; opacity: 0.85;">
        Remitente: <strong>${escapeHtmlSafe(params.remitenteNombre)}</strong> &lt;${escapeHtmlSafe(params.remitenteCorreo)}&gt;<br>
        Control de Combustible: ${escapeHtmlSafe(cfg.telefonoContacto)}
      </p>
    </div>
  </div>
</body>
</html>`;
}
