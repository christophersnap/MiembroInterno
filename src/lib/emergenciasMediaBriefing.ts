import {
  EmergenciasFilterState,
  ExecutiveEmergenciasSummary,
  NormalizedEmergencia,
} from './emergenciasStats';
import {
  ConsolidadoRedesData,
  EmergenciasReportConfig,
  ReportDateTimeRangeInfo,
  computeConsolidadoRedesData,
} from './emergenciasReportConfig';

export interface MediaBriefingPoint {
  categoria: string;
  titulo: string;
  texto: string;
}

export interface MediaBriefingOutput {
  tituloGuia: string;
  subtituloPeriodo: string;
  titularSugerido: string;
  puntosClave: MediaBriefingPoint[];
  mensajesPreventivos: string[];
  cierreInstitucional: string;
  textoPlanoCopiar: string;
}

function fmtInt(n: number): string {
  return new Intl.NumberFormat('es-SV').format(Math.round(n));
}

function fmtPct(n: number): string {
  return `${n.toFixed(1)}%`;
}

function joinListEs(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} y ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

/**
 * Generador determinístico (100% local, sin IA ni consumo de tokens) de guía de vocería
 * y punteo para medios de comunicación a partir de las estadísticas reales filtradas.
 */
export function generateMediaBriefing(params: {
  records: NormalizedEmergencia[];
  summary: ExecutiveEmergenciasSummary;
  filters: EmergenciasFilterState;
  dateTimeRange: ReportDateTimeRangeInfo;
  reportConfig: EmergenciasReportConfig;
  consolidado?: ConsolidadoRedesData;
}): MediaBriefingOutput {
  const { records, summary, filters, dateTimeRange, reportConfig } = params;
  const cons = params.consolidado || computeConsolidadoRedesData(records, summary, filters);
  const institucion = reportConfig.institucionNombre.trim() || 'Cruz Verde Salvadoreña';
  const telefono = reportConfig.redesTelefonoEmergencia.trim() || '2284-5792';
  const sitioWeb = reportConfig.redesSitioWeb.trim() || 'www.cruzverdesv.org';
  const socialHandles = [
    reportConfig.redesFacebook ? `Facebook: ${reportConfig.redesFacebook}` : '',
    reportConfig.redesTwitter ? `X: ${reportConfig.redesTwitter}` : '',
    reportConfig.redesInstagram ? `Instagram: ${reportConfig.redesInstagram}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const total = summary.total;
  const periodoTexto = dateTimeRange.formalNote.replace(/^Datos obtenidos\s+/i, '');
  const subtituloPeriodo = dateTimeRange.shortLabel;

  // Titular sugerido listo para leer en cámara, radio o comunicado
  const titularSugerido =
    total === 0
      ? `Durante el período consultado (${subtituloPeriodo}), ${institucion} no registra incidentes con los filtros aplicados.`
      : `Durante el período comprendido ${periodoTexto}, ${institucion} atendió y registró un total de ${fmtInt(total)} emergencias a nivel institucional, alcanzando un ${fmtPct(summary.tasaEfectividadPct)} de atenciones efectivas (${fmtInt(summary.atencionesEfectivas)} casos).`;

  const puntosClave: MediaBriefingPoint[] = [];

  if (total > 0) {
    // 1. Balance general y efectividad operativa
    const ritmoDiario =
      summary.activeDays > 1
        ? ` Esto equivale a un promedio de ${summary.avgPerDay.toFixed(1)} servicios por día durante ${fmtInt(summary.activeDays)} días con actividad registrada.`
        : summary.activeDays === 1
        ? ' El corte corresponde a una jornada operativa concentrada en 1 día.'
        : '';

    const noEfectivos = summary.noAtendidos + summary.falsasAlarmas;
    const detalleNoEfectivos =
      noEfectivos > 0
        ? ` Además, se contabilizaron ${fmtInt(summary.noAtendidos)} casos no atendidos (por traslado previo u otros factores) y ${fmtInt(summary.falsasAlarmas)} falsas alarmas.`
        : ' No se reportaron falsas alarmas ni casos no atendidos en este corte.';

    puntosClave.push({
      categoria: 'Balance General',
      titulo: 'Volumen de atención y efectividad',
      texto: `Se registraron ${fmtInt(total)} eventos en total, de los cuales ${fmtInt(summary.atencionesEfectivas)} (${fmtPct(summary.tasaEfectividadPct)}) correspondieron a atenciones efectivas.${ritmoDiario}${detalleNoEfectivos}`,
    });

    // 2. Accidentes de tránsito y seguridad vial
    if (cons.transitoTotal > 0) {
      const pctTransito = (cons.transitoTotal / total) * 100;
      const subTransito = cons.transitoSubs
        .filter((s) => s.count > 0)
        .map((s) => `${fmtInt(s.count)} ${s.label.toLowerCase()}`);
      puntosClave.push({
        categoria: 'Vialidad',
        titulo: 'Accidentes de tránsito',
        texto: `Los incidentes viales sumaron ${fmtInt(cons.transitoTotal)} casos (${fmtPct(pctTransito)} del total): ${joinListEs(subTransito)}.${cons.transitoTotal >= 10 ? ' Se trata de uno de los principales focos de respuesta en carretera.' : ''}`,
      });
    }

    // 3. Emergencias médicas, rescates e incendios
    const bloqueOpPartes: string[] = [];
    if (cons.medicasTotal > 0) {
      bloqueOpPartes.push(
        `${fmtInt(cons.medicasTotal)} emergencias médicas y de trauma (${fmtPct((cons.medicasTotal / total) * 100)})`
      );
    }
    if (cons.rescatesTotal > 0) {
      const subRes = cons.rescatesSubs
        .filter((s) => s.count > 0)
        .map((s) => `${fmtInt(s.count)} ${s.label.toLowerCase()}`);
      bloqueOpPartes.push(
        `${fmtInt(cons.rescatesTotal)} rescates técnicos (${joinListEs(subRes)})`
      );
    }
    if (cons.incendiosTotal > 0) {
      const subInc = cons.incendiosSubs
        .filter((s) => s.count > 0)
        .map((s) => `${fmtInt(s.count)} ${s.label.toLowerCase()}`);
      bloqueOpPartes.push(`${fmtInt(cons.incendiosTotal)} incendios (${joinListEs(subInc)})`);
    }
    if (cons.ginecoobstetrico > 0) {
      bloqueOpPartes.push(`${fmtInt(cons.ginecoobstetrico)} atenciones ginecoobstétricas`);
    }
    if (cons.servicioSocialYAmbulancia > 0) {
      bloqueOpPartes.push(
        `${fmtInt(cons.servicioSocialYAmbulancia)} servicios sociales y traslados en ambulancia`
      );
    }
    if (cons.monitoreoYRiesgos > 0) {
      bloqueOpPartes.push(
        `${fmtInt(cons.monitoreoYRiesgos)} acciones preventivas de monitoreo y atención de riesgos`
      );
    }
    if (bloqueOpPartes.length > 0) {
      puntosClave.push({
        categoria: 'Respuesta Operativa',
        titulo: 'Desglose por tipo de intervención',
        texto: `El despliegue prehospitalario y de auxilio incluyó ${joinListEs(bloqueOpPartes)}.`,
      });
    }

    // 4. Fallecidos / Recuperación (tono respetuoso e institucional)
    if (cons.fallecidosTotal > 0) {
      const causasFall = cons.fallecidosSubs
        .filter((s) => s.count > 0)
        .map((s) => `${fmtInt(s.count)} por ${s.label.toLowerCase()}`);
      puntosClave.push({
        categoria: 'Saldo Crítico',
        titulo: 'Lamentables fallecimientos y recuperación',
        texto: `Lamentablemente se registraron ${fmtInt(cons.fallecidosTotal)} casos de personas fallecidas o en proceso de recuperación (${fmtPct((cons.fallecidosTotal / total) * 100)} del total)${causasFall.length > 0 ? `: ${joinListEs(causasFall)}` : ''}. La institución expresa sus condolencias a las familias afectadas y reitera el llamado a extremar precauciones.`,
      });
    } else {
      puntosClave.push({
        categoria: 'Saldo Positivo',
        titulo: 'Sin fallecimientos registrados',
        texto:
          'Durante el período analizado no se reportan fallecimientos en los registros atendidos con los filtros actuales, lo que resalta la importancia de la prevención y la atención oportuna.',
      });
    }

    // 5. Tipos principales
    const top3Tipos = summary.byTipo.slice(0, 3);
    if (top3Tipos.length > 0) {
      const lista = top3Tipos.map(
        (t) => `${t.label} (${fmtInt(t.count)} · ${fmtPct(t.percentage)})`
      );
      puntosClave.push({
        categoria: 'Mayor Incidencia',
        titulo: 'Principales motivos de llamada',
        texto: `Las tres causas más frecuentes de atención fueron: ${joinListEs(lista)}.`,
      });
    }

    // 6. Cobertura territorial y despliegue
    const top3Secc = summary.bySeccional
      .filter((s) => s.label !== 'Sin seccional')
      .slice(0, 3)
      .map((s) => `${s.label} (${fmtInt(s.count)})`);
    const top3Depto = summary.byDepartamento
      .filter((d) => d.label !== 'Sin departamento')
      .slice(0, 3)
      .map((d) => `${d.label} (${fmtInt(d.count)})`);

    const terrPartes: string[] = [
      `Se movilizaron ${fmtInt(summary.seccionalesActivas)} seccionales y ${fmtInt(summary.equiposActivos)} equipos/unidades en ${fmtInt(summary.departamentosActivos)} departamentos`,
    ];
    if (top3Secc.length > 0) {
      terrPartes.push(`las seccionales con mayor demanda fueron ${joinListEs(top3Secc)}`);
    }
    if (top3Depto.length > 0) {
      terrPartes.push(`y los departamentos con mayor incidencia fueron ${joinListEs(top3Depto)}`);
    }
    puntosClave.push({
      categoria: 'Cobertura Nacional',
      titulo: 'Despliegue territorial y seccionales',
      texto: `${terrPartes.join('; ')}.`,
    });

    // 7. Horarios y días pico
    const franjaTop = summary.byFranja
      .filter((f) => f.label !== 'Sin hora')
      .sort((a, b) => b.count - a.count)[0];
    if (summary.peakHour && summary.peakHour.total > 0) {
      const partesHora = [
        `El pico horario se concentró alrededor de las ${summary.peakHour.hora} (${fmtInt(summary.peakHour.total)} casos)`,
      ];
      if (franjaTop) {
        partesHora.push(`siendo la franja de mayor carga ${franjaTop.label} (${fmtPct(franjaTop.percentage)})`);
      }
      if (summary.peakDay && summary.peakDay.count > 0) {
        partesHora.push(`y el día más activo ${summary.peakDay.label} (${fmtInt(summary.peakDay.count)} casos)`);
      }
      puntosClave.push({
        categoria: 'Horarios Críticos',
        titulo: 'Momentos de mayor demanda operativa',
        texto: `${partesHora.join(', ')}.`,
      });
    }

    // 8. Perfil demográfico
    const knownGenTotal = summary.hombreCount + summary.mujerCount;
    if (knownGenTotal > 0 || summary.edadPromedio !== null) {
      const demoPartes: string[] = [];
      if (knownGenTotal > 0) {
        demoPartes.push(
          `de los casos con género registrado, ${fmtInt(summary.hombreCount)} fueron hombres (${fmtPct(cons.hombresPct)}) y ${fmtInt(summary.mujerCount)} mujeres (${fmtPct(cons.mujeresPct)})`
        );
      }
      if (summary.edadPromedio !== null) {
        demoPartes.push(`la edad promedio fue de ${summary.edadPromedio.toFixed(1)} años`);
      }
      const grupoTop = summary.byGrupoEtario
        .filter((g) => g.label !== 'No especificado')
        .sort((a, b) => b.count - a.count)[0];
      if (grupoTop) {
        demoPartes.push(`con mayor concentración en el grupo ${grupoTop.label} (${fmtPct(grupoTop.percentage)})`);
      }
      puntosClave.push({
        categoria: 'Perfil de Atención',
        titulo: 'Demografía de las personas atendidas',
        texto: `${demoPartes.join(', ').replace(/^./, (c) => c.toUpperCase())}.`,
      });
    }
  }

  // Mensajes preventivos dinámicos según los datos reales del informe
  const mensajesPreventivos: string[] = [];
  if (cons.transitoTotal > 0) {
    mensajesPreventivos.push(
      'Seguridad vial: Respetar límites de velocidad, no conducir bajo efectos del alcohol o fatiga, usar cinturón o casco certificado y evitar el uso del celular al volante.'
    );
  }
  if (cons.incendiosTotal > 0) {
    mensajesPreventivos.push(
      'Prevención de incendios: Revisar instalaciones eléctricas y válvulas de gas, no quemar basura ni maleza y reportar cualquier conato de inmediato.'
    );
  }
  if (cons.monitoreoYRiesgos > 0) {
    mensajesPreventivos.push(
      'Gestión de riesgos y clima: Evitar cruzar ríos o quebradas crecidas, asegurar techos y mantenerse atento a las recomendaciones oficiales de protección y monitoreo.'
    );
  }
  if (cons.medicasTotal > 0) {
    mensajesPreventivos.push(
      'Cuidado de la salud: Ante síntomas de alarma (dolor en el pecho, dificultad para respirar, desmayos o fiebre persistente), solicitar asistencia prehospitalaria oportuna sin automedicarse.'
    );
  }
  if (cons.rescatesTotal > 0) {
    mensajesPreventivos.push(
      'Prevención en zonas de riesgo: Extremar medidas en zonas montañosas, cuerpos de agua y carreteras; acatar las indicaciones del personal de rescate y socorro.'
    );
  }
  if (summary.falsasAlarmas > 0) {
    mensajesPreventivos.push(
      `Uso responsable de líneas de auxilio: Se recuerda a la población no realizar llamadas falsas (${fmtInt(summary.falsasAlarmas)} registradas en este corte), ya que cada unidad movilizada puede salvar otra vida.`
    );
  }
  if (mensajesPreventivos.length === 0) {
    mensajesPreventivos.push(
      'Mantener la calma ante cualquier emergencia, brindar ubicación exacta y seguir las indicaciones del operador mientras llega la unidad.'
    );
  }

  const cierreInstitucional = `${institucion} mantiene activo su personal y flota en todo el país las 24 horas del día. Ante cualquier emergencia, comuníquese a nuestra línea directa ${telefono} o consulte nuestros canales oficiales en ${sitioWeb}${socialHandles ? ` (${socialHandles})` : ''}.`;

  const lines: string[] = [
    `GUÍA DE VOCERÍA Y PUNTEO PARA MEDIOS — ${institucion.toUpperCase()}`,
    `Período: ${subtituloPeriodo}`,
    '',
    'TITULAR SUGERIDO:',
    titularSugerido,
    '',
    'PUNTOS CLAVE PARA DECLARACIONES:',
    ...puntosClave.map((p, idx) => `${idx + 1}. [${p.categoria}] ${p.titulo}: ${p.texto}`),
    '',
    'MENSAJES PREVENTIVOS:',
    ...mensajesPreventivos.map((m) => `• ${m}`),
    '',
    'CIERRE INSTITUCIONAL:',
    cierreInstitucional,
  ];

  return {
    tituloGuia: 'Guía de Vocería y Punteo para Medios de Comunicación',
    subtituloPeriodo,
    titularSugerido,
    puntosClave,
    mensajesPreventivos,
    cierreInstitucional,
    textoPlanoCopiar: lines.join('\n'),
  };
}
