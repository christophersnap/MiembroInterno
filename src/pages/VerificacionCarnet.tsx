import React, { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ShieldCheck, ShieldAlert, Loader2, Clock, Phone, PhoneCall, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { generateSecureQrToken, isSecureQrToken } from '../utils/qrSecurity';
import { parseCargosSecundarios } from '../utils/cargosCatalog';
import { getApiUrl } from '../lib/api';
import { toTelHref } from '../utils/phoneMask';
import { formatFechaSV } from '../utils/dateUtils';

export default function VerificacionCarnet() {
  const { carnetId } = useParams<{ carnetId: string }>();
  const [socorrista, setSocorrista] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [config, setConfig] = useState<any>({});
  const [allowedFields, setAllowedFields] = useState<Record<string, boolean>>({
    foto: true,
    carnetId: true,
    nombre: true,
    cargoInstitucional: true,
    cargoAdministrativo: true,
    seccional: true,
    estado: true,
    dui: true,
    telefono: true,
    contactoEmergencia: true,
    email: true,
    fechaNacimiento: true,
    fechaIngreso: true,
    tipoSangre: true,
    motoristaAutorizado: true,
    licencias: true,
    cursos: true,
    carnetImagen: true
  });
  const [watermarkedImage, setWatermarkedImage] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(300); // 5 minutos = 300 segundos
  const [isExpired, setIsExpired] = useState(false);

  // Temporizador de 5 minutos
  useEffect(() => {
    if (loading || error || !socorrista) return;
    const interval = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          setIsExpired(true);
          setSocorrista(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [loading, error, !socorrista]);

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    const loadConfig = async () => {
      try {
        let confObj: any = {};
        let foundFields: Record<string, boolean> | null = null;

        // 1. Fuente principal autoritativa: tabla configuracion en Supabase (lectura pública)
        const { data, error: confErr } = await supabase.from('configuracion').select('*');
        if (!confErr && data) {
          data.forEach((item: any) => {
            if (item.clave === 'verificacion_titulo') confObj.verificacion_titulo = item.valor;
            if (item.clave === 'verificacion_mensaje') confObj.verificacion_mensaje = item.valor;
            if (item.clave === 'logos' && item.valor) {
              try { confObj.logos = JSON.parse(item.valor); } catch (e) {}
            }
            if (item.clave === 'verificacion_fields') {
              let parsed: any = null;
              if (item.valor) {
                try { parsed = typeof item.valor === 'string' ? JSON.parse(item.valor) : item.valor; } catch (e) {}
              }
              if (!parsed && item.verificacion_fields && typeof item.verificacion_fields === 'object') {
                parsed = item.verificacion_fields;
              }
              if (parsed && typeof parsed === 'object') {
                foundFields = parsed;
              }
            }
          });
        }

        // 2. Respaldo desde API local SQLite si faltan campos
        if (!foundFields) {
          try {
            const apiRes = await fetch(getApiUrl('/api/configuracion'));
            if (apiRes.ok) {
              const apiJson = await apiRes.json();
              if (apiJson.verificacion_titulo && !confObj.verificacion_titulo) confObj.verificacion_titulo = apiJson.verificacion_titulo;
              if (apiJson.verificacion_mensaje && !confObj.verificacion_mensaje) confObj.verificacion_mensaje = apiJson.verificacion_mensaje;
              if (apiJson.verificacion_fields) {
                foundFields = typeof apiJson.verificacion_fields === 'string'
                  ? JSON.parse(apiJson.verificacion_fields)
                  : apiJson.verificacion_fields;
              }
            }
          } catch (e) {}
        }

        // 3. Último respaldo: public_config.json en Storage (solo para completar lo que falte)
        if (!foundFields || !confObj.logos) {
          try {
            const { data: { publicUrl } } = supabase.storage
              .from('socorristas')
              .getPublicUrl('public_config.json');
            const res = await fetch(`${publicUrl}?t=${Date.now()}`);
            if (res.ok) {
              const pubData = await res.json();
              if (!confObj.verificacion_titulo && pubData.verificacion_titulo) confObj.verificacion_titulo = pubData.verificacion_titulo;
              if (!confObj.verificacion_mensaje && pubData.verificacion_mensaje) confObj.verificacion_mensaje = pubData.verificacion_mensaje;
              if (!confObj.logos && pubData.logos) confObj.logos = pubData.logos;
              if (!foundFields && pubData.verificacion_fields) foundFields = pubData.verificacion_fields;
            }
          } catch (e) {}
        }

        setConfig(confObj);
        if (foundFields) {
          setAllowedFields(prev => ({ ...prev, ...foundFields }));
        }
      } catch (err) {
        console.error('Error loading config from Supabase', err);
      }
    };
    loadConfig();
  }, []);

  useEffect(() => {
    if (!carnetId) return;

    const fetchSocorrista = async () => {
      try {
        const cleanParam = (carnetId || '').trim();
        let targetCarnet = '';

        // Seguridad estricta: únicamente se permite consultar mediante token criptográfico no secuencial (16 hex)
        if (!isSecureQrToken(cleanParam)) {
          throw new Error('Por seguridad institucional, no se permite consultar carnets directamente mediante el código en la URL. Utiliza el código QR oficial o el verificador de credenciales.');
        }

        const { data: allSocs, error: socListErr } = await supabase
          .from('socorristas')
          .select('id, carnet');

        if (socListErr) {
          throw new Error('No se pudo validar el token de verificación.');
        }

        const matched = (allSocs || []).find(s =>
          generateSecureQrToken(s.carnet, s.id).toLowerCase() === cleanParam.toLowerCase()
        );
        if (matched && matched.carnet) {
          targetCarnet = matched.carnet;
        } else {
          throw new Error('Código QR de verificación no válido o expirado.');
        }

        const { data: rawSoc, error: fetchErr } = await supabase
          .from('socorristas')
          .select('*')
          .eq('carnet', targetCarnet)
          .single();

        if (fetchErr || !rawSoc) {
          throw new Error('Carnet no encontrado o código no válido.');
        }

        let secNombreRow: { nombre: string } | null = null;
        if (rawSoc.seccional_id) {
          const { data: secRes } = await supabase
            .from('seccionales')
            .select('nombre')
            .eq('id', rawSoc.seccional_id)
            .maybeSingle();
          if (secRes) secNombreRow = secRes;
        }

        const data = { ...rawSoc, seccionales: secNombreRow };

        const { data: cursosData } = await supabase
          .from('socorrista_cursos')
          .select(`
            cursos (
              nombre
            )
          `)
          .eq('socorrista_id', data.id);

        let contactoNombre = data.contacto_emergencia_nombre || '';
        let contactoTelefono = data.contacto_emergencia_telefono || '';
        let contactoNombre2 = data.contacto_emergencia_nombre_2 || '';
        let contactoTelefono2 = data.contacto_emergencia_telefono_2 || '';

        if (!contactoNombre && !contactoTelefono) {
          try {
            const { data: confRow } = await supabase
              .from('configuracion')
              .select('valor')
              .eq('clave', `socorrista_emergencia_${data.id}`)
              .maybeSingle();
            if (confRow && confRow.valor) {
              const parsed = JSON.parse(confRow.valor);
              contactoNombre = parsed.contacto_emergencia_nombre || '';
              contactoTelefono = parsed.contacto_emergencia_telefono || '';
              contactoNombre2 = parsed.contacto_emergencia_nombre_2 || '';
              contactoTelefono2 = parsed.contacto_emergencia_telefono_2 || '';
            }
          } catch (e) {}
        }

        let cargosSecundarios = parseCargosSecundarios(data.cargos_secundarios);
        if (cargosSecundarios.length === 0) {
          try {
            const { data: cargoRow } = await supabase
              .from('configuracion')
              .select('valor')
              .eq('clave', `socorrista_cargos_${data.id}`)
              .maybeSingle();
            if (cargoRow?.valor) {
              cargosSecundarios = parseCargosSecundarios(cargoRow.valor);
            }
          } catch (e) {}
        }

        setSocorrista({
          ...data,
          cargos_secundarios: cargosSecundarios,
          contacto_emergencia_nombre: contactoNombre,
          contacto_emergencia_telefono: contactoTelefono,
          contacto_emergencia_nombre_2: contactoNombre2,
          contacto_emergencia_telefono_2: contactoTelefono2,
          seccional_nombre: Array.isArray(data.seccionales) ? data.seccionales[0]?.nombre || 'N/A' : data.seccionales?.nombre || 'N/A',
          cursos: (cursosData || []).map((c: any) => ({
            nombre: c.cursos?.nombre || 'N/A'
          }))
        });

        if (data.carnet_generado_url) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            canvas.width = img.width * 0.5;
            canvas.height = img.height * 0.5;
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
            ctx.font = 'bold 24px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
            ctx.shadowBlur = 4;
            ctx.shadowOffsetX = 2;
            ctx.shadowOffsetY = 2;
            const stepX = 200;
            const stepY = 150;
            for (let x = -canvas.width; x < canvas.width * 2; x += stepX) {
              for (let y = -canvas.height; y < canvas.height * 2; y += stepY) {
                ctx.save();
                ctx.translate(x, y);
                ctx.rotate(-Math.PI / 6);
                ctx.fillText('COPIA DIGITAL NO VÁLIDA', 0, 0);
                ctx.restore();
              }
            }
            ctx.restore();
            setWatermarkedImage(canvas.toDataURL('image/jpeg', 0.4));
          };
          img.src = data.carnet_generado_url;
        }

      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchSocorrista();
  }, [carnetId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col justify-center items-center">
        <Loader2 className="h-12 w-12 text-primary animate-spin mb-4" />
        <p className="text-gray-600">Verificando credencial...</p>
      </div>
    );
  }

  if (isExpired) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col justify-center items-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-2xl max-w-md w-full text-center border-t-4 border-amber-500 animate-in fade-in zoom-in-95">
          <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <Clock className="w-8 h-8" />
          </div>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-2xs font-bold bg-amber-100 text-amber-800 mb-2">
            Sesión Temporal Finalizada (5 min)
          </span>
          <h1 className="text-xl font-black text-gray-950 mb-2">Verificación Temporal Expirada</h1>
          <p className="text-xs text-gray-600 leading-relaxed mb-6">
            Por estrictas políticas de seguridad y protección de datos institucionales de Cruz Verde Salvadoreña, la consulta temporal generada por el código QR ha expirado tras transcurrir 5 minutos.
          </p>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-gray-700">
            <p className="font-semibold text-gray-900 mb-1">¿Desea consultar nuevamente?</p>
            <p className="text-2xs text-gray-500">Por favor, vuelva a escanear el código QR físico impreso en el carnet oficial del elemento.</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !socorrista) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col justify-center items-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-lg max-w-md w-full text-center space-y-4">
          <ShieldAlert className="h-20 w-20 text-red-500 mx-auto" />
          <h1 className="text-2xl font-bold text-gray-900">Verificación Fallida</h1>
          <p className="text-sm text-gray-600 leading-relaxed">{error || 'El carnet escaneado no existe en nuestros registros.'}</p>
          <div className="pt-2">
            <Link
              to="/verificar"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition"
            >
              Ir al Verificador de Credenciales
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md mx-auto bg-white rounded-xl shadow-xl overflow-hidden">
        <div className="bg-primary px-6 py-8 text-center relative">
          <div className="mb-3 inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-2xs font-bold bg-white/20 backdrop-blur-xs text-white border border-white/30 shadow-xs">
            <Clock className="w-3.5 h-3.5 text-emerald-300 animate-pulse" />
            <span>Consulta Temporal Segura: {formatTimer(timeLeft)}</span>
          </div>

          {config.logos?.verificacion ? (
            <img 
              src={config.logos.verificacion} 
              alt="Logo" 
              className="h-20 w-auto mx-auto mb-4 object-contain rounded bg-white p-1"
            />
          ) : (
            <ShieldCheck className="h-16 w-16 text-green-400 mx-auto mb-4" />
          )}
          <h1 className="text-2xl font-bold text-white mb-2">
            {config.verificacion_titulo || 'Verificación de Carnet'}
          </h1>
          <p className="text-blue-100 text-sm">
            {config.verificacion_mensaje || 'Este carnet es auténtico y pertenece a un elemento activo de la institución.'}
          </p>
        </div>

        <div className="p-6">
          <div className="text-center mb-6">
            {allowedFields.foto !== false && (
              <div className="relative inline-block">
                {socorrista.foto_url ? (
                  <img
                    src={socorrista.foto_url}
                    alt="Foto del Socorrista"
                    className="h-32 w-32 rounded-full object-cover border-4 border-white shadow-lg mx-auto"
                  />
                ) : (
                  <div className="h-32 w-32 rounded-full bg-gray-200 flex items-center justify-center text-gray-500 font-bold text-2xl border-4 border-white shadow-lg mx-auto">
                    {(socorrista.primer_nombre?.[0] || '') + (socorrista.primer_apellido?.[0] || '')}
                  </div>
                )}
                {allowedFields.estado !== false && (
                  socorrista.estado === 'Activo' ? (
                    <span className="absolute bottom-0 right-0 block h-6 w-6 rounded-full bg-green-400 border-2 border-white" title="Activo" />
                  ) : (
                    <span className="absolute bottom-0 right-0 block h-6 w-6 rounded-full bg-red-400 border-2 border-white" title="Inactivo" />
                  )
                )}
              </div>
            )}
            {allowedFields.nombre !== false && (
              <h2 className="mt-4 text-xl font-bold text-gray-900">
                {socorrista.primer_nombre} {socorrista.primer_apellido}
              </h2>
            )}
            {allowedFields.cargoInstitucional !== false && (
              <div className="mt-1">
                <p className="text-sm font-bold text-primary">
                  {socorrista.cargo_institucional || 'SOCORRISTA'}
                </p>
                {parseCargosSecundarios(socorrista.cargos_secundarios).length > 0 && (
                  <p className="text-xs font-medium text-emerald-700 mt-0.5">
                    {parseCargosSecundarios(socorrista.cargos_secundarios).join(' | ')}
                  </p>
                )}
              </div>
            )}
            {allowedFields.cargoAdministrativo !== false && socorrista.cargo_administrativo && (
              <p className="text-xs font-medium text-gray-500 mt-1">
                {socorrista.cargo_administrativo}
              </p>
            )}
          </div>

          <div className="border-t border-gray-200 pt-4">
            <dl className="divide-y divide-gray-200">
              {allowedFields.carnetId !== false && (
                <div className="py-3 flex justify-between">
                  <dt className="text-sm font-medium text-gray-500">ID Carnet</dt>
                  <dd className="text-sm font-bold text-gray-900">{socorrista.carnet}</dd>
                </div>
              )}
              {allowedFields.dui !== false && (
                <div className="py-3 flex justify-between">
                  <dt className="text-sm font-medium text-gray-500">DUI</dt>
                  <dd className="text-sm text-gray-900">{socorrista.dui || '-'}</dd>
                </div>
              )}
              {allowedFields.seccional !== false && (
                <div className="py-3 flex justify-between">
                  <dt className="text-sm font-medium text-gray-500">Seccional</dt>
                  <dd className="text-sm text-gray-900">{socorrista.seccional_nombre || '-'}</dd>
                </div>
              )}
              {allowedFields.fechaIngreso !== false && (
                <div className="py-3 flex justify-between">
                  <dt className="text-sm font-medium text-gray-500">Fecha de Ingreso</dt>
                  <dd className="text-sm text-gray-900">
                    {socorrista.fecha_ingreso ? formatFechaSV(socorrista.fecha_ingreso) : '-'}
                  </dd>
                </div>
              )}
              {allowedFields.fechaNacimiento !== false && (
                <div className="py-3 flex justify-between">
                  <dt className="text-sm font-medium text-gray-500">Cumpleaños / Fecha Nac.</dt>
                  <dd className="text-sm text-gray-900">
                    {socorrista.fecha_nacimiento ? formatFechaSV(socorrista.fecha_nacimiento) : '-'}
                  </dd>
                </div>
              )}
              {allowedFields.telefono !== false && (
                <div className="py-3 flex justify-between">
                  <dt className="text-sm font-medium text-gray-500">Teléfono</dt>
                  <dd className="text-sm text-gray-900">{socorrista.telefono || '-'}</dd>
                </div>
              )}
              {allowedFields.contactoEmergencia !== false && (socorrista.contacto_emergencia_telefono || socorrista.contacto_emergencia_telefono_2) && (
                <div className="py-3.5 flex flex-col bg-red-50/70 -mx-4 px-4 sm:-mx-6 sm:px-6 border-y border-red-200/80 my-1">
                  <dt className="text-2xs font-bold text-red-800 uppercase tracking-wide flex items-center mb-2">
                    <PhoneCall className="w-3.5 h-3.5 mr-1.5 text-red-600 shrink-0" />
                    Contacto(s) de Emergencia (Avisos)
                  </dt>
                  <dd className="space-y-2">
                    {socorrista.contacto_emergencia_telefono && (
                      <div className="flex items-center justify-between bg-white p-2.5 rounded-lg border border-red-200 shadow-2xs">
                        <div className="min-w-0 pr-2">
                          <span className="text-2xs font-bold text-red-700 block uppercase">Contacto 1</span>
                          <span className="text-xs font-semibold text-gray-900 truncate block">
                            {socorrista.contacto_emergencia_nombre || 'Familiar / Tutor'}
                          </span>
                        </div>
                        <a
                          href={toTelHref(socorrista.contacto_emergencia_telefono)}
                          className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-red-600 hover:bg-red-700 active:scale-95 transition-all shadow-xs shrink-0"
                        >
                          <Phone className="w-3.5 h-3.5 mr-1.5" />
                          <span>Llamar: {socorrista.contacto_emergencia_telefono}</span>
                        </a>
                      </div>
                    )}
                    {socorrista.contacto_emergencia_telefono_2 && (
                      <div className="flex items-center justify-between bg-white p-2.5 rounded-lg border border-red-200 shadow-2xs">
                        <div className="min-w-0 pr-2">
                          <span className="text-2xs font-bold text-red-700 block uppercase">Contacto 2</span>
                          <span className="text-xs font-semibold text-gray-900 truncate block">
                            {socorrista.contacto_emergencia_nombre_2 || 'Contacto Secundario'}
                          </span>
                        </div>
                        <a
                          href={toTelHref(socorrista.contacto_emergencia_telefono_2)}
                          className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-red-600 hover:bg-red-700 active:scale-95 transition-all shadow-xs shrink-0"
                        >
                          <Phone className="w-3.5 h-3.5 mr-1.5" />
                          <span>Llamar: {socorrista.contacto_emergencia_telefono_2}</span>
                        </a>
                      </div>
                    )}
                  </dd>
                </div>
              )}
              {allowedFields.motoristaAutorizado !== false && (
                <div className="py-3 flex justify-between items-center">
                  <dt className="text-sm font-medium text-gray-500">Autorización Vehicular</dt>
                  <dd className="text-sm text-gray-900 text-right">
                    {socorrista.motorista_autorizado ? (
                      <span className="text-green-600 font-medium">Conductor Autorizado</span>
                    ) : (
                      <span className="text-red-600 font-medium">Conductor No Autorizado</span>
                    )}
                  </dd>
                </div>
              )}
              {allowedFields.licencias !== false && (
                <div className="py-3 flex flex-col">
                  <dt className="text-sm font-medium text-gray-500 mb-1">Licencias</dt>
                  <dd className="text-sm text-gray-900">
                    {socorrista.licencia_vehiculo_numero || socorrista.licencia_moto_numero ? (
                      <div className="space-y-1">
                        {socorrista.licencia_vehiculo_numero && (
                          <div>
                            <span className="font-medium text-xs text-gray-500">Vehículo:</span>{' '}
                            {socorrista.licencia_vehiculo_numero}
                            {socorrista.licencia_vehiculo_clase ? ` (${socorrista.licencia_vehiculo_clase})` : ''}
                          </div>
                        )}
                        {socorrista.licencia_moto_numero && (
                          <div>
                            <span className="font-medium text-xs text-gray-500">Motocicleta:</span>{' '}
                            {socorrista.licencia_moto_numero}
                          </div>
                        )}
                      </div>
                    ) : (
                      '-'
                    )}
                  </dd>
                </div>
              )}
              {allowedFields.tipoSangre !== false && (
                <div className="py-3 flex justify-between">
                  <dt className="text-sm font-medium text-gray-500">Tipo de Sangre</dt>
                  <dd className="text-sm text-gray-900">{socorrista.tipo_sangre || '-'}</dd>
                </div>
              )}
              {allowedFields.email !== false && (
                <div className="py-3 flex justify-between">
                  <dt className="text-sm font-medium text-gray-500">Email</dt>
                  <dd className="text-sm text-gray-900">{socorrista.email || '-'}</dd>
                </div>
              )}
              {allowedFields.estado !== false && (
                <div className="py-3 space-y-2">
                  <div className="flex justify-between items-center gap-3">
                    <dt className="text-sm font-medium text-gray-500 shrink-0">Estado</dt>
                    <dd className="text-sm flex items-center flex-wrap justify-end gap-2">
                      <span className={`px-2.5 py-0.5 inline-flex text-xs leading-5 font-semibold rounded-full ${
                        socorrista.estado === 'Activo' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                      }`}>
                        {socorrista.estado}
                      </span>
                    </dd>
                  </div>
                  {socorrista.estado !== 'Activo' && (
                    <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        Consulte con su director de seccional sobre su última asistencia o para reactivar
                      </span>
                    </div>
                  )}
                </div>
              )}
            </dl>
          </div>

          {allowedFields.cursos !== false && (
            <div className="mt-6 border-t border-gray-200 pt-4">
              <h3 className="text-sm font-medium text-gray-900 mb-2">Cursos Realizados</h3>
              {socorrista.cursos && socorrista.cursos.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {socorrista.cursos.map((c: any, index: number) => (
                    <span key={index} className="px-2 py-1 bg-blue-50 text-blue-700 text-[10px] rounded-md border border-blue-100">
                      {c.nombre}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500">-</p>
              )}
            </div>
          )}

          {allowedFields.carnetImagen !== false && (socorrista.carnet_generado_url || watermarkedImage) && (
            <div className="mt-8 border-t border-gray-200 pt-6">
              <h3 className="text-sm font-medium text-gray-900 mb-4 text-center">Imagen del Carnet</h3>
              <div className="relative rounded-lg overflow-hidden shadow-md max-w-[200px] mx-auto min-h-[150px] flex items-center justify-center bg-gray-100">
                {watermarkedImage ? (
                  <img src={watermarkedImage} alt="Carnet" className="w-full h-auto block" />
                ) : (
                  <Loader2 className="h-8 w-8 text-primary animate-spin" />
                )}
              </div>
            </div>
          )}
        </div>

        <div className="bg-gray-50 px-6 py-4 border-t border-gray-200 text-center">
          <p className="text-xs text-gray-500">
            Verificación oficial. Cruz Verde Salvadoreña © {new Date().getFullYear()}
          </p>
        </div>
      </div>
    </div>
  );
}
