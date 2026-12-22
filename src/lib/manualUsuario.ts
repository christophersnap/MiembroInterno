import { supabase } from './supabase';
import { getApiUrl } from './api';
import { optimizeImageForUpload } from '../utils/imageOptimizer';

export const MANUAL_CONFIG_FALLBACK_KEY = 'manual_usuario_secciones_v1';

export interface ManualImageItem {
  id: string;
  url: string;
  titulo: string;
  descripcion?: string;
}

export interface ManualSection {
  id: string | number;
  slug: string;
  titulo: string;
  resumen: string;
  categoria: string;
  icono: string;
  contenido_html: string;
  imagenes: ManualImageItem[];
  pdf_url: string | null;
  pdf_nombre: string | null;
  roles_permitidos: string[];
  permisos_requeridos: string[];
  orden: number;
  activo: boolean;
  updated_by_nombre: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ManualRoleOption {
  value: string;
  label: string;
  description: string;
}

export interface ManualPermissionOption {
  key: string;
  label: string;
  group: string;
}

export const MANUAL_CATEGORIES = [
  'Primeros Pasos',
  'Credenciales y Carnet',
  'Operaciones',
  'Logística y Solicitudes',
  'Administración del Sistema',
  'Preguntas Frecuentes',
] as const;

export const MANUAL_ICONS = [
  { value: 'compass', label: 'Brújula / Inicio' },
  { value: 'user', label: 'Usuario / Perfil' },
  { value: 'id-card', label: 'Carnet' },
  { value: 'shield', label: 'Seguridad / QR' },
  { value: 'megaphone', label: 'Anuncios / Noticias' },
  { value: 'lifebuoy', label: 'Soporte' },
  { value: 'users', label: 'Socorristas' },
  { value: 'fuel', label: 'Combustible' },
  { value: 'wrench', label: 'Mantenimiento' },
  { value: 'clipboard', label: 'Solicitudes' },
  { value: 'printer', label: 'Generar / Imprimir' },
  { value: 'settings', label: 'Configuración' },
  { value: 'book', label: 'Guía / Manual' },
  { value: 'file-text', label: 'Documento / PDF' },
] as const;

export const DEFAULT_MANUAL_ROLES: ManualRoleOption[] = [
  { value: 'todos', label: 'Todos los usuarios', description: 'Visible para cualquier usuario autenticado' },
  { value: 'socorrista', label: 'Socorrista', description: 'Elementos con cuenta de socorrista' },
  { value: 'director', label: 'Director', description: 'Directores y jefaturas de seccional' },
  { value: 'operador', label: 'Operador', description: 'Personal operativo o administrativo' },
  { value: 'admin', label: 'Admin', description: 'Administradores del sistema' },
];

export const MANUAL_PERMISSION_OPTIONS: ManualPermissionOption[] = [
  { key: 'view_dashboard', label: 'Dashboard', group: 'Principal' },
  { key: 'view_archivos', label: 'Archivos', group: 'Principal' },
  { key: 'view_anuncios', label: 'Anuncios', group: 'Principal' },
  { key: 'view_socorristas', label: 'Socorristas / Mi Seccional', group: 'Operaciones' },
  { key: 'view_vehiculos', label: 'Vehículos', group: 'Operaciones' },
  { key: 'view_cursos', label: 'Cursos', group: 'Operaciones' },
  { key: 'view_meritos', label: 'Méritos y Premios', group: 'Operaciones' },
  { key: 'view_formularios', label: 'Formularios', group: 'Operaciones' },
  { key: 'view_seccionales', label: 'Seccionales', group: 'Operaciones' },
  { key: 'view_directorio', label: 'Directorio', group: 'Operaciones' },
  { key: 'view_solicitudes_combustible', label: 'Combustible', group: 'Solicitudes' },
  { key: 'view_solicitudes_compra', label: 'Mantenimiento / Compras', group: 'Solicitudes' },
  { key: 'view_solicitudes_carnet', label: 'Gestión Solicitudes de Carnet', group: 'Solicitudes' },
  { key: 'view_solicitar_carnet', label: 'Solicitar Carnet', group: 'Credenciales' },
  { key: 'view_carnet', label: 'Generar Carnet Oficial', group: 'Credenciales' },
  { key: 'view_verificar_carnet', label: 'Verificar Carnet', group: 'Credenciales' },
  { key: 'view_soporte', label: 'Soporte', group: 'Sistema' },
  { key: 'view_accesos', label: 'Accesos y Roles', group: 'Sistema' },
  { key: 'view_config', label: 'Configuración', group: 'Sistema' },
  { key: 'view_activity', label: 'Actividad', group: 'Sistema' },
];

export const DEFAULT_MANUAL_SECTIONS: ManualSection[] = [
  {
    id: 'default-bienvenida-acceso',
    slug: 'bienvenida-acceso',
    titulo: 'Bienvenida y Acceso al Sistema',
    resumen: 'Cómo iniciar sesión, navegar por el menú lateral y consultar tus permisos activos.',
    categoria: 'Primeros Pasos',
    icono: 'compass',
    contenido_html:
      '<h2>Bienvenido al Sistema Institucional</h2><p>Esta guía reúne paso a paso el funcionamiento de cada módulo disponible según tu <strong>nivel de acceso</strong>. Utiliza el índice lateral o el buscador para encontrar rápidamente la sección que necesitas.</p><h3>Cómo iniciar sesión</h3><ol><li>Ingresa con tu correo electrónico o tu número de carnet y contraseña registrada.</li><li>Si el sistema solicita un cambio obligatorio de contraseña en tu primer acceso, define una clave segura de al menos 8 caracteres.</li><li>Para miembros extranjeros con residencia en El Salvador, el registro valida el documento registrado (pasaporte o número de residencia).</li></ol><h3>Navegación principal</h3><ul><li>El menú lateral organiza tus módulos por categoría: <strong>Principal</strong>, <strong>Operaciones</strong>, <strong>Gestión &amp; Logística</strong>, <strong>Credenciales</strong> y <strong>Sistema</strong>.</li><li>Solo verás las opciones habilitadas para tu rol o permisos asignados.</li><li>Desde tu nombre de usuario en la barra inferior puedes revisar <em>Mis Accesos</em> o cerrar sesión de forma segura.</li></ul><blockquote>Consejo: Si necesitas un permiso adicional para una gestión específica, comunícate con la administración o envía una solicitud desde el módulo de <strong>Soporte</strong>.</blockquote>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['todos'],
    permisos_requeridos: [],
    orden: 10,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-mi-perfil-carnet-digital',
    slug: 'mi-perfil-carnet-digital',
    titulo: 'Mi Perfil y Carnet Digital',
    resumen: 'Actualiza tu fotografía, datos personales, ficha institucional y visualiza tu carnet.',
    categoria: 'Primeros Pasos',
    icono: 'user',
    contenido_html:
      '<h2>Gestión de tu Perfil Personal</h2><p>En la pestaña <strong>Mi Perfil</strong> puedes consultar tu información registrada como socorrista, cursos, méritos, contacto de emergencia y tu historial de carnets.</p><h3>Actualizar información</h3><ol><li>Revisa que tus nombres y apellidos coincidan exactamente con tu DUI o documento de residencia.</li><li>Si solicitas un cambio de datos o fotografía, este quedará pendiente de aprobación antes de reflejarse en tu expediente oficial.</li><li>Si tu estado institucional aparece como <em>Inactivo</em>, únicamente tendrás acceso a tu perfil hasta regularizar tu situación.</li></ol><h3>Recomendaciones para tu fotografía</h3><ul><li>Rostro centrado, iluminación uniforme y sin gorra, lentes oscuros ni filtros.</li><li>Portar el uniforme oficial limpio y en posición frontal.</li><li>Cuando la herramienta lo solicite, puedes recortar y ajustar brillo o contraste antes de enviar.</li></ul>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['todos'],
    permisos_requeridos: [],
    orden: 20,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-solicitar-carnet-oficial',
    slug: 'solicitar-carnet-oficial',
    titulo: 'Cómo Solicitar tu Carnet Oficial',
    resumen: 'Pasos para enviar una solicitud individual o corregir una solicitud observada.',
    categoria: 'Credenciales y Carnet',
    icono: 'id-card',
    contenido_html:
      '<h2>Solicitud de Carnet Oficial</h2><p>Desde la opción <strong>Solicitar Carnet</strong> puedes tramitar tu emisión inicial, renovación o reposición (sujeto a los permisos habilitados por la administración).</p><h3>Enviar una nueva solicitud</h3><ol><li>Verifica tu número de carnet y tus nombres completos según documento oficial.</li><li>Selecciona el tipo de solicitud (<em>Nuevo</em>, <em>Cambio</em> o <em>Reposición</em>) e indica el motivo si aplica.</li><li>Sube o toma tu fotografía oficial y revisa el análisis automático de calidad.</li><li>Confirma el envío para que quede registrada en estado <strong>Pendiente</strong>.</li></ol><h3>Seguimiento y correcciones</h3><ul><li>El sistema conserva siempre la <strong>fecha original de solicitud</strong>, incluso si la solicitud es observada y luego corregida.</li><li>Si tu solicitud aparece como <strong>Observada</strong>, abre el detalle para leer la observación exacta, realiza el ajuste solicitado y reenvía la corrección.</li><li>Todo el historial de estados y observaciones queda guardado cronológicamente para consulta.</li><li>Por privacidad, las acciones realizadas por el administrador se muestran únicamente bajo el nombre <strong>Admin</strong>.</li></ul>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['todos'],
    permisos_requeridos: ['view_solicitar_carnet'],
    orden: 30,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-verificar-carnet-qr',
    slug: 'verificar-carnet-qr',
    titulo: 'Verificar Autenticidad de Carnets (QR)',
    resumen: 'Cómo validar un carnet oficial escaneando el código QR o ingresando su código.',
    categoria: 'Credenciales y Carnet',
    icono: 'shield',
    contenido_html:
      '<h2>Verificación de Credenciales</h2><p>El módulo <strong>Verificar Carnet</strong> permite confirmar en segundos si una credencial física o digital pertenece a un elemento activo y autorizado.</p><ol><li>Abre la pestaña <strong>Verificar Carnet</strong> o escanea el código QR del carnet con la cámara del dispositivo.</li><li>Compara el nombre, fotografía, número de carnet, seccional y estado de membresía.</li><li>Si el documento aparece como <em>Inactivo</em> o no coincide con el portador, repórtalo inmediatamente a la dirección correspondiente.</li></ol>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['todos'],
    permisos_requeridos: ['view_verificar_carnet'],
    orden: 40,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-noticias-anuncios-archivos',
    slug: 'noticias-anuncios-archivos',
    titulo: 'Noticias, Anuncios y Archivos',
    resumen: 'Consulta comunicados institucionales, reglamentos y documentos descargables.',
    categoria: 'Primeros Pasos',
    icono: 'megaphone',
    contenido_html:
      '<h2>Comunicación y Documentos Oficiales</h2><p>Mantente al día con los avisos oficiales publicados para tu seccional o para toda la institución.</p><ul><li><strong>Noticias:</strong> Artículos destacados, campañas y coberturas institucionales visibles desde el inicio y el banner principal.</li><li><strong>Anuncios:</strong> Comunicados internos dirigidos según tu rol, seccional o usuario.</li><li><strong>Archivos:</strong> Repositorio central de reglamentos, formatos, guías y documentos oficiales disponibles para consulta y descarga.</li></ul>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['todos'],
    permisos_requeridos: [],
    orden: 50,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-soporte-incidencias',
    slug: 'soporte-incidencias',
    titulo: 'Soporte Técnico y Reporte de Incidencias',
    resumen: 'Cómo reportar errores del sistema, adjuntar capturas y dar seguimiento al ticket.',
    categoria: 'Primeros Pasos',
    icono: 'lifebuoy',
    contenido_html:
      '<h2>Mesa de Soporte</h2><p>Si detectas algún error, necesitas ayuda con un trámite o requieres ajustes en tu cuenta, utiliza la pestaña <strong>Soporte</strong> o el botón flotante de acceso rápido.</p><ol><li>Selecciona el tipo de caso (<em>Sistema</em>, <em>Usuario</em>, <em>Carnet</em>, etc.).</li><li>Describe brevemente el problema indicando en qué pantalla ocurrió.</li><li>Adjunta una o más capturas de pantalla para agilizar la solución.</li><li>Podrás consultar el estado de tu reporte (<em>Pendiente</em>, <em>En revisión</em> o <em>Finalizado</em>) y la respuesta agregada.</li></ol>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['todos'],
    permisos_requeridos: ['view_soporte'],
    orden: 60,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-gestion-socorristas-directorio',
    slug: 'gestion-socorristas-directorio',
    titulo: 'Gestión de Socorristas, Cursos y Directorio',
    resumen: 'Consulta y administra el padrón de elementos de tu seccional, cargos y especialidades.',
    categoria: 'Operaciones',
    icono: 'users',
    contenido_html:
      '<h2>Socorristas y Estructura Operativa</h2><p>Los usuarios con alcance seccional o global pueden consultar y actualizar el personal autorizado, filtrar por departamento o seccional y revisar su expediente.</p><ul><li><strong>Socorristas / Mi Seccional:</strong> Lista de elementos con búsqueda por nombre, carnet, cargo y estado.</li><li><strong>Nuevo Socorrista:</strong> Permite seleccionar nacionalidad (El Salvador con DUI/carnet de minoridad, o extranjero con pasaporte/residencia).</li><li><strong>Méritos y Premios:</strong> Los registros en el panel principal se ordenan por la fecha real del acontecimiento o misión.</li><li><strong>Directorio y Seccionales:</strong> Permite filtrar automáticamente seccionales por departamento.</li></ul>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['director', 'operador', 'admin'],
    permisos_requeridos: ['view_socorristas', 'view_directorio'],
    orden: 70,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-solicitudes-combustible',
    slug: 'solicitudes-combustible',
    titulo: 'Solicitudes de Combustible',
    resumen: 'Creación, seguimiento, impresión de comprobantes y reglas de cierre de solicitudes.',
    categoria: 'Logística y Solicitudes',
    icono: 'fuel',
    contenido_html:
      '<h2>Trámite de Combustible</h2><p>Desde <strong>Combustible</strong> o el centro unificado de <strong>Solicitudes</strong> puedes registrar y supervisar pedidos de combustible para las unidades asignadas.</p><h3>Estados y cierre</h3><ul><li>Por defecto, los filtros activos muestran las solicitudes en proceso (ocultando las finalizadas o canceladas).</li><li>Para consultar registros cerrados, cambia explícitamente el filtro a <strong>Finalizadas</strong> o <strong>Canceladas</strong>.</li><li>Una vez finalizada o cancelada, la solicitud queda bloqueada: solo se puede <strong>Solicitar reactivación</strong> para que el usuario autorizado (por defecto Admin) la reabra.</li></ul>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['director', 'operador', 'admin'],
    permisos_requeridos: ['view_solicitudes_combustible'],
    orden: 80,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-solicitudes-mantenimiento',
    slug: 'solicitudes-mantenimiento',
    titulo: 'Solicitudes de Mantenimiento y Compras',
    resumen: 'Registro de requerimientos para vehículos o equipo, cotizaciones e historial.',
    categoria: 'Logística y Solicitudes',
    icono: 'wrench',
    contenido_html:
      '<h2>Mantenimiento y Compras</h2><p>Gestiona solicitudes de reparación, repuestos, insumos o mantenimiento de unidades y equipos institucionales.</p><ol><li>Completa los datos de la unidad o equipo, tipo de servicio y justificación.</li><li>Adjunta cotizaciones o fotografías de respaldo cuando sea necesario.</li><li>Consulta el historial de estados y descarga el documento PDF oficial cuando la solicitud avance.</li><li>Las solicitudes finalizadas o canceladas requieren autorización para reactivarse.</li></ol>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['director', 'operador', 'admin'],
    permisos_requeridos: ['view_solicitudes_compra'],
    orden: 90,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-gestion-solicitudes-carnet',
    slug: 'gestion-solicitudes-carnet',
    titulo: 'Revisión de Solicitudes de Carnet',
    resumen: 'Acciones individuales y en lote, observaciones, historial y filtros avanzados.',
    categoria: 'Logística y Solicitudes',
    icono: 'clipboard',
    contenido_html:
      '<h2>Gestión de Solicitudes de Carnet</h2><p>Según el alcance configurado (<em>por usuario</em>, <em>por seccional</em> o <em>global</em>), podrás revisar las solicitudes entrantes y validar cargo institucional, especialidades y fotografía.</p><h3>Funciones clave</h3><ul><li><strong>Acciones en lote:</strong> Selecciona varias solicitudes activas para aprobar, poner en revisión, observar o cerrar simultáneamente.</li><li><strong>Orden y rango de fechas:</strong> Ordena por pendientes, últimos solicitados o filtra por mes, semana o rango personalizado.</li><li><strong>Observaciones e historial:</strong> Todas las observaciones previas y correcciones se guardan en la línea de tiempo y mantienen siempre la fecha de solicitud original.</li><li><strong>Privacidad del administrador:</strong> Las acciones ejecutadas por cuentas de administrador se muestran como <strong>Admin</strong> sin revelar correo ni nombre personal.</li></ul>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['director', 'operador', 'admin'],
    permisos_requeridos: ['view_solicitudes_carnet'],
    orden: 100,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-generar-carnet-oficial',
    slug: 'generar-carnet-oficial',
    titulo: 'Generador de Carnet Oficial y Guidelines',
    resumen: 'Uso de plantillas, ajuste de textos y fotos, guías de alineación y cambio de estado.',
    categoria: 'Credenciales y Carnet',
    icono: 'printer',
    contenido_html:
      '<h2>Generación Oficial de Credenciales</h2><p>En <strong>Carnet Oficial</strong> se preparan las credenciales listas para impresión a partir de las solicitudes aprobadas.</p><h3>Herramienta Guidelines</h3><ul><li>Haz clic en el botón <strong>Guidelines</strong> en la parte superior de la vista previa para activar o desactivar líneas de referencia horizontales y verticales.</li><li>Arrastra cada línea sobre el carnet para alinear elementos con precisión usando porcentajes (X / Y).</li><li>Puedes agregar más guías, usar presets de centro o márgenes, cambiar su color o bloquearlas; nunca se imprimen en el archivo final.</li></ul><h3>Cambio de estado al generar</h3><p>Al presionar <strong>Generar Carnet</strong>, un modal te preguntará a qué estado deseas mover la solicitud asociada (por ejemplo <em>En impresión</em>, <em>Lista para entrega</em>, <em>Completado</em> o mantener el estado actual).</p>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['operador', 'admin'],
    permisos_requeridos: ['view_carnet'],
    orden: 110,
    activo: true,
    updated_by_nombre: 'Admin',
  },
  {
    id: 'default-accesos-roles-configuracion',
    slug: 'accesos-roles-configuracion',
    titulo: 'Control de Accesos, Roles y Configuración',
    resumen: 'Administración de permisos, fondos de fotografía, manual de usuario y ajustes globales.',
    categoria: 'Administración del Sistema',
    icono: 'settings',
    contenido_html:
      '<h2>Administración Global (Solo Admin)</h2><p>Desde <strong>Accesos</strong> y <strong>Configuración</strong> se administran las políticas de seguridad y el comportamiento de todo el sistema.</p><ul><li><strong>Roles y permisos:</strong> Define qué módulos y alcance (<em>usuario</em>, <em>seccional</em> o <em>global</em>) tiene cada rol o usuario individual.</li><li><strong>Solicitud de carnet:</strong> Configura qué tipos de usuario pueden solicitar carnet, si se permite sin iniciar sesión y el mensaje personalizado cuando esté restringido.</li><li><strong>Reactivación de solicitudes cerradas:</strong> Por defecto, únicamente Admin puede reactivar solicitudes finalizadas o canceladas.</li><li><strong>Fondo personalizado de fotos:</strong> Configura el fondo institucional opcional para el recorte automático de fotografías de carnet.</li><li><strong>Manual de Usuario:</strong> Edita secciones, texto enriquecido, imágenes de apoyo, PDF adjuntos y niveles de acceso directamente desde la pestaña <strong>Manual de Usuario</strong>.</li></ul>',
    imagenes: [],
    pdf_url: null,
    pdf_nombre: null,
    roles_permitidos: ['admin'],
    permisos_requeridos: ['view_accesos', 'view_config'],
    orden: 120,
    activo: true,
    updated_by_nombre: 'Admin',
  },
];

export function slugifyManualTitle(input: string): string {
  const base = String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || `seccion-${Date.now()}`;
}

export function sanitizeManualHtml(html: string): string {
  if (!html) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return html.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const blockedTags = [
    'script',
    'style',
    'iframe',
    'object',
    'embed',
    'form',
    'input',
    'button',
    'textarea',
    'select',
    'meta',
    'link',
    'base',
  ];
  blockedTags.forEach((tag) => {
    doc.querySelectorAll(tag).forEach((el) => el.remove());
  });

  doc.querySelectorAll('*').forEach((el) => {
    Array.from(el.attributes).forEach((attr) => {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (
        (name === 'href' || name === 'src') &&
        (/^\s*javascript:/i.test(val) || /^\s*vbscript:/i.test(val))
      ) {
        el.removeAttribute(attr.name);
      } else if (name === 'src' && /^data:/i.test(val) && !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(val)) {
        el.removeAttribute(attr.name);
      }
    });

    const tag = el.tagName.toLowerCase();
    if (tag === 'a') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
    if (tag === 'img') {
      el.setAttribute('referrerPolicy', 'no-referrer');
      el.setAttribute('loading', 'lazy');
    }
  });

  return doc.body.innerHTML;
}

export function stripHtmlToPlainText(html: string): string {
  if (!html) return '';
  if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  }
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function estimateReadingMinutes(html: string): number {
  const words = stripHtmlToPlainText(html).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 180));
}

export function getPdfEmbedUrl(rawUrl?: string | null): { embedUrl: string | null; isDrive: boolean } {
  const url = String(rawUrl || '').trim();
  if (!url) return { embedUrl: null, isDrive: false };
  if (/^\s*javascript:/i.test(url)) return { embedUrl: null, isDrive: false };

  const driveMatch = url.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/i);
  if (driveMatch && driveMatch[1]) {
    return {
      embedUrl: `https://drive.google.com/file/d/${driveMatch[1]}/preview`,
      isDrive: true,
    };
  }

  return { embedUrl: url, isDrive: false };
}

function isMissingManualTableError(error: any): boolean {
  if (!error) return false;
  const msg = String(error.message || error.details || '').toLowerCase();
  const code = String(error.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('manual_usuario_secciones') &&
      (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('not found')))
  );
}

function normalizeImagenes(raw: any): ManualImageItem[] {
  let list: any[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {}
  }
  return list
    .filter((it) => it && typeof it.url === 'string' && it.url.trim().length > 0)
    .map((it, idx) => ({
      id: String(it.id || `img-${idx}-${Date.now()}`),
      url: String(it.url).trim(),
      titulo: String(it.titulo || '').trim(),
      descripcion: it.descripcion ? String(it.descripcion).trim() : '',
    }));
}

function normalizeStringArray(raw: any, fallback: string[] = []): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean);
      }
    } catch {}
  }
  return fallback;
}

function normalizeSection(row: any): ManualSection {
  const rolesRaw = normalizeStringArray(row.roles_permitidos, ['todos']);
  const permisosRaw = Array.isArray(row.permisos_requeridos)
    ? row.permisos_requeridos.map((v: any) => String(v || '').trim()).filter(Boolean)
    : [];

  return {
    id: row.id ?? row.slug ?? `sec-${Date.now()}`,
    slug: String(row.slug || slugifyManualTitle(row.titulo || 'seccion')),
    titulo: String(row.titulo || 'Sección sin título').trim(),
    resumen: String(row.resumen || '').trim(),
    categoria: String(row.categoria || 'Primeros Pasos').trim(),
    icono: String(row.icono || 'book').trim(),
    contenido_html: String(row.contenido_html || ''),
    imagenes: normalizeImagenes(row.imagenes),
    pdf_url: row.pdf_url ? String(row.pdf_url).trim() : null,
    pdf_nombre: row.pdf_nombre ? String(row.pdf_nombre).trim() : null,
    roles_permitidos: rolesRaw.length > 0 ? rolesRaw : ['todos'],
    permisos_requeridos: permisosRaw,
    orden: Number.isFinite(Number(row.orden)) ? Number(row.orden) : 10,
    activo: row.activo !== false,
    updated_by_nombre: row.updated_by_nombre ? String(row.updated_by_nombre).trim() : null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

export function canUserViewManualSection(
  section: ManualSection,
  opts: {
    role?: string | null;
    permissions?: Record<string, boolean>;
    isAdmin?: boolean;
    previewRole?: string | null;
  }
): boolean {
  const preview = opts.previewRole ? opts.previewRole.trim().toLowerCase() : null;
  const effectiveIsAdmin = preview ? preview === 'admin' || preview === 'superadmin' : Boolean(opts.isAdmin);
  const effectiveRole = preview || String(opts.role || 'socorrista').trim().toLowerCase();

  if (effectiveIsAdmin) {
    // Admin en vista real ve todo (incluyendo borradores); en vista previa 'admin' solo ve activas visibles a admin
    return preview ? section.activo : true;
  }

  if (!section.activo) return false;

  const roles = (section.roles_permitidos || []).map((r) => r.trim().toLowerCase());
  const allowsAllRoles = roles.length === 0 || roles.includes('todos');
  const matchesRole = allowsAllRoles || roles.includes(effectiveRole);

  if (!matchesRole) return false;

  // En vista previa por rol (admin simulando otro rol), filtramos por rol declarado
  if (preview) {
    return true;
  }

  const reqPerms = (section.permisos_requeridos || []).filter(Boolean);
  if (reqPerms.length === 0) return true;

  const permsMap = opts.permissions || {};
  return reqPerms.some((p) => Boolean(permsMap[p]));
}

export interface LoadManualResult {
  sections: ManualSection[];
  storageMode: 'table' | 'config' | 'seed';
  tableMissing: boolean;
}

export async function loadManualSections(): Promise<LoadManualResult> {
  // 1. Primary: dedicated table public.manual_usuario_secciones
  try {
    const { data, error } = await supabase
      .from('manual_usuario_secciones')
      .select('*')
      .order('orden', { ascending: true })
      .order('id', { ascending: true });

    if (!error && Array.isArray(data)) {
      if (data.length > 0) {
        return {
          sections: data.map(normalizeSection),
          storageMode: 'table',
          tableMissing: false,
        };
      }
      return {
        sections: DEFAULT_MANUAL_SECTIONS,
        storageMode: 'seed',
        tableMissing: false,
      };
    }

    if (error && !isMissingManualTableError(error)) {
      console.warn('Error loading manual_usuario_secciones:', error);
    }

    if (error && isMissingManualTableError(error)) {
      // 2. Fallback: configuracion table
      const fallbackSections = await loadFromConfigFallback();
      if (fallbackSections) {
        return { sections: fallbackSections, storageMode: 'config', tableMissing: true };
      }
      return { sections: DEFAULT_MANUAL_SECTIONS, storageMode: 'seed', tableMissing: true };
    }
  } catch (err) {
    console.warn('Manual table fallback:', err);
  }

  const fallbackSections = await loadFromConfigFallback();
  if (fallbackSections) {
    return { sections: fallbackSections, storageMode: 'config', tableMissing: true };
  }
  return { sections: DEFAULT_MANUAL_SECTIONS, storageMode: 'seed', tableMissing: true };
}

async function loadFromConfigFallback(): Promise<ManualSection[] | null> {
  try {
    const { data } = await supabase
      .from('configuracion')
      .select('valor')
      .eq('clave', MANUAL_CONFIG_FALLBACK_KEY)
      .maybeSingle();
    if (data?.valor) {
      const parsed = JSON.parse(data.valor);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .map(normalizeSection)
          .sort((a, b) => a.orden - b.orden);
      }
    }
  } catch {}
  return null;
}

async function saveAllToConfigFallback(sections: ManualSection[]): Promise<{ ok: boolean; error?: string }> {
  try {
    const serialized = JSON.stringify(sections);
    const { data: existing } = await supabase
      .from('configuracion')
      .select('clave')
      .eq('clave', MANUAL_CONFIG_FALLBACK_KEY)
      .maybeSingle();

    if (existing) {
      const { error } = await supabase
        .from('configuracion')
        .update({ valor: serialized })
        .eq('clave', MANUAL_CONFIG_FALLBACK_KEY);
      if (error) return { ok: false, error: error.message };
    } else {
      const { error } = await supabase
        .from('configuracion')
        .insert([{ clave: MANUAL_CONFIG_FALLBACK_KEY, valor: serialized }]);
      if (error) return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'No se pudo guardar en respaldo de configuración.' };
  }
}

export async function saveManualSection(
  draft: Omit<ManualSection, 'id'> & { id?: string | number },
  allCurrentSections: ManualSection[],
  tableMissing: boolean
): Promise<{ ok: boolean; section?: ManualSection; sections?: ManualSection[]; usedFallback?: boolean; error?: string }> {
  const cleanSlug = slugifyManualTitle(draft.slug || draft.titulo);
  const sanitizedHtml = sanitizeManualHtml(draft.contenido_html || '');
  const payload = {
    slug: cleanSlug,
    titulo: draft.titulo.trim(),
    resumen: draft.resumen.trim(),
    categoria: draft.categoria.trim() || 'Primeros Pasos',
    icono: draft.icono || 'book',
    contenido_html: sanitizedHtml,
    imagenes: draft.imagenes || [],
    pdf_url: draft.pdf_url ? draft.pdf_url.trim() : null,
    pdf_nombre: draft.pdf_nombre ? draft.pdf_nombre.trim() : null,
    roles_permitidos: draft.roles_permitidos?.length ? draft.roles_permitidos : ['todos'],
    permisos_requeridos: draft.permisos_requeridos || [],
    orden: Number.isFinite(Number(draft.orden)) ? Number(draft.orden) : 10,
    activo: draft.activo !== false,
    updated_by_nombre: 'Admin',
  };

  if (!tableMissing) {
    const isNumericDbId =
      draft.id !== undefined &&
      draft.id !== null &&
      typeof draft.id === 'number' &&
      Number.isFinite(draft.id);
    const isStringNumericDbId =
      typeof draft.id === 'string' && /^\d+$/.test(draft.id);

    try {
      if (isNumericDbId || isStringNumericDbId) {
        const dbId = Number(draft.id);
        const { data, error } = await supabase
          .from('manual_usuario_secciones')
          .update(payload)
          .eq('id', dbId)
          .select('*')
          .single();

        if (!error && data) {
          const saved = normalizeSection(data);
          return { ok: true, section: saved };
        }
        if (error && !isMissingManualTableError(error)) {
          return { ok: false, error: error.message };
        }
      } else {
        // Ensure unique slug on insert
        const existsSlug = allCurrentSections.some(
          (s) => s.slug === payload.slug && String(s.id) !== String(draft.id || '')
        );
        const finalSlug = existsSlug ? `${payload.slug}-${Date.now().toString(36).slice(-4)}` : payload.slug;

        const { data, error } = await supabase
          .from('manual_usuario_secciones')
          .insert([{ ...payload, slug: finalSlug }])
          .select('*')
          .single();

        if (!error && data) {
          const saved = normalizeSection(data);
          return { ok: true, section: saved };
        }
        if (error && !isMissingManualTableError(error)) {
          return { ok: false, error: error.message };
        }
      }
    } catch (err: any) {
      console.warn('Manual table save failed, using fallback:', err);
    }
  }

  // Fallback to configuracion JSON
  const nowIso = new Date().toISOString();
  const existingIdx = allCurrentSections.findIndex((s) => String(s.id) === String(draft.id || ''));
  let savedSection: ManualSection;
  let nextList: ManualSection[];

  if (existingIdx >= 0) {
    savedSection = {
      ...allCurrentSections[existingIdx],
      ...payload,
      updated_at: nowIso,
    };
    nextList = allCurrentSections.map((s, i) => (i === existingIdx ? savedSection : s));
  } else {
    savedSection = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...payload,
      created_at: nowIso,
      updated_at: nowIso,
    };
    nextList = [...allCurrentSections, savedSection];
  }

  nextList.sort((a, b) => a.orden - b.orden);
  const fbRes = await saveAllToConfigFallback(nextList);
  if (!fbRes.ok) {
    return { ok: false, error: fbRes.error };
  }
  return { ok: true, section: savedSection, sections: nextList, usedFallback: true };
}

export async function deleteManualSection(
  target: ManualSection,
  allCurrentSections: ManualSection[],
  tableMissing: boolean
): Promise<{ ok: boolean; sections?: ManualSection[]; error?: string }> {
  const isDbId =
    (typeof target.id === 'number' && Number.isFinite(target.id)) ||
    (typeof target.id === 'string' && /^\d+$/.test(target.id));

  if (!tableMissing && isDbId) {
    const { error } = await supabase
      .from('manual_usuario_secciones')
      .delete()
      .eq('id', Number(target.id));

    if (!error) {
      return {
        ok: true,
        sections: allCurrentSections.filter((s) => String(s.id) !== String(target.id)),
      };
    }
    if (!isMissingManualTableError(error)) {
      return { ok: false, error: error.message };
    }
  }

  const nextList = allCurrentSections.filter((s) => String(s.id) !== String(target.id));
  const fbRes = await saveAllToConfigFallback(nextList);
  if (!fbRes.ok) return { ok: false, error: fbRes.error };
  return { ok: true, sections: nextList };
}

export async function reorderManualSections(
  orderedList: ManualSection[],
  tableMissing: boolean
): Promise<{ ok: boolean; error?: string }> {
  const reindexed = orderedList.map((sec, idx) => ({
    ...sec,
    orden: (idx + 1) * 10,
  }));

  if (!tableMissing) {
    const dbItems = reindexed.filter(
      (s) =>
        (typeof s.id === 'number' && Number.isFinite(s.id)) ||
        (typeof s.id === 'string' && /^\d+$/.test(s.id))
    );
    if (dbItems.length > 0) {
      try {
        await Promise.all(
          dbItems.map((s) =>
            supabase
              .from('manual_usuario_secciones')
              .update({ orden: s.orden })
              .eq('id', Number(s.id))
          )
        );
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Error al reordenar secciones.' };
      }
    }
  }

  return saveAllToConfigFallback(reindexed);
}

export async function seedDefaultManualSectionsToDb(): Promise<{ ok: boolean; error?: string }> {
  try {
    const rows = DEFAULT_MANUAL_SECTIONS.map((s) => ({
      slug: s.slug,
      titulo: s.titulo,
      resumen: s.resumen,
      categoria: s.categoria,
      icono: s.icono,
      contenido_html: s.contenido_html,
      imagenes: s.imagenes,
      pdf_url: s.pdf_url,
      pdf_nombre: s.pdf_nombre,
      roles_permitidos: s.roles_permitidos,
      permisos_requeridos: s.permisos_requeridos,
      orden: s.orden,
      activo: s.activo,
      updated_by_nombre: 'Admin',
    }));

    const { error } = await supabase
      .from('manual_usuario_secciones')
      .upsert(rows, { onConflict: 'slug', ignoreDuplicates: true });

    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'No se pudieron inicializar las secciones.' };
  }
}

export async function uploadManualImage(rawFile: File, maxDimension = 1500): Promise<string> {
  const file = await optimizeImageForUpload(rawFile, {
    profile: 'banner',
    modulo: 'manual_usuario',
    bucketId: 'socorristas',
    customMaxDim: maxDimension,
  });
  const cleanName = `manual_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;

  // 1. Supabase Storage
  try {
    const { error: uploadErr } = await supabase.storage
      .from('socorristas')
      .upload(`manual/${cleanName}`, file, {
        cacheControl: '3600',
        upsert: true,
        contentType: file.type || undefined,
      });

    if (!uploadErr) {
      const { data } = supabase.storage.from('socorristas').getPublicUrl(`manual/${cleanName}`);
      if (data?.publicUrl) {
        return data.publicUrl;
      }
    }
  } catch {}

  // 2. Backend upload route fallback
  try {
    const formData = new FormData();
    formData.append('archivo', file);
    const res = await fetch(getApiUrl('/api/upload-file'), {
      method: 'POST',
      body: formData,
    });
    if (res.ok) {
      const json = await res.json();
      if (json?.url) return json.url;
    }
  } catch {}

  // 3. Compressed data URL fallback
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(raw);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(raw);
      img.src = raw;
    };
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadManualPdf(file: File): Promise<{ url: string; nombre: string }> {
  const safeBase = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `manual/pdf/${Date.now()}_${safeBase}`;

  // 1. Supabase Storage
  try {
    const { error } = await supabase.storage
      .from('socorristas')
      .upload(storagePath, file, {
        cacheControl: '3600',
        upsert: true,
        contentType: file.type || 'application/pdf',
      });

    if (!error) {
      const { data } = supabase.storage.from('socorristas').getPublicUrl(storagePath);
      if (data?.publicUrl) {
        return { url: data.publicUrl, nombre: file.name };
      }
    }
  } catch {}

  // 2. Backend /api/upload-file fallback
  const formData = new FormData();
  formData.append('archivo', file);
  const res = await fetch(getApiUrl('/api/upload-file'), {
    method: 'POST',
    body: formData,
  });
  if (res.ok) {
    const json = await res.json();
    if (json?.url) {
      return { url: json.url, nombre: file.name };
    }
  }

  throw new Error('No se pudo subir el archivo PDF. Verifica el almacenamiento o usa un enlace externo (ej. Google Drive).');
}
