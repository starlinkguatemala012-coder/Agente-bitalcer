// ─── Security Report Generator ───────────────────────────────────────────────
// Genera reportes de seguridad estructurados en Markdown a partir de los
// resultados del security-scanner. Diseñado para ser consumido por el LLM
// y presentado al usuario en la UI.

const SEVERITY_EMOJI = {
  critical: '🔴',
  high: '🟠',
  medium: '🟡',
  low: '🔵',
  info: 'ℹ️'
};

const SEVERITY_LABEL = {
  critical: 'CRÍTICO',
  high: 'ALTO',
  medium: 'MEDIO',
  low: 'BAJO',
  info: 'INFORMATIVO'
};

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

export function generateSecurityReport(scanResult) {
  if (!scanResult || !scanResult.findings) {
    return '## ⚠️ Sin resultados\nNo se generaron hallazgos de seguridad.';
  }

  const { target, scope, summary, findings, scanners, errors, duration } = scanResult;
  const lines = [];

  lines.push(`# 🛡️ Reporte de Seguridad Web`);
  lines.push('');
  lines.push(`**Objetivo:** ${target}`);
  lines.push(`**Alcance:** ${scope}`);
  lines.push(`**Fecha:** ${new Date().toLocaleDateString('es-GT', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`);
  lines.push(`**Duración:** ${(duration / 1000).toFixed(1)}s`);
  lines.push(`**Escáneres ejecutados:** ${(scanners || []).join(', ')}`);
  lines.push('');

  // Summary table
  lines.push('## 📊 Resumen de Hallazgos');
  lines.push('');
  lines.push('| Severidad | Cantidad |');
  lines.push('|-----------|----------|');
  if (summary) {
    lines.push(`| ${SEVERITY_EMOJI.critical} Crítico | **${summary.critical}** |`);
    lines.push(`| ${SEVERITY_EMOJI.high} Alto | **${summary.high}** |`);
    lines.push(`| ${SEVERITY_EMOJI.medium} Medio | **${summary.medium}** |`);
    lines.push(`| ${SEVERITY_EMOJI.low} Bajo | **${summary.low}** |`);
    lines.push(`| ${SEVERITY_EMOJI.info} Informativo | **${summary.info}** |`);
    lines.push(`| **Total** | **${summary.total}** |`);
  }
  lines.push('');

  // Risk score
  const riskScore = calculateRiskScore(summary);
  lines.push(`### Puntuación de Riesgo: ${riskScore.score}/100 — ${riskScore.label}`);
  lines.push(`${riskScore.bar}`);
  lines.push('');

  // Findings by severity
  const groupedFindings = groupBySeverity(findings);

  for (const severity of ['critical', 'high', 'medium', 'low', 'info']) {
    const group = groupedFindings[severity];
    if (!group || group.length === 0) continue;

    lines.push(`## ${SEVERITY_EMOJI[severity]} Hallazgos ${SEVERITY_LABEL[severity]}`);
    lines.push('');

    for (let i = 0; i < group.length; i++) {
      const f = group[i];
      lines.push(`### ${i + 1}. ${f.title}`);
      lines.push('');
      lines.push(`**Escáner:** ${f.scanner} | **Severidad:** ${SEVERITY_LABEL[severity]}`);
      lines.push('');
      lines.push(f.description);
      if (f.evidence) {
        lines.push('');
        lines.push(`**Evidencia:** \`${f.evidence}\``);
      }
      if (f.remediation) {
        lines.push('');
        lines.push(`**Remediación:** ${f.remediation}`);
      }
      if (f.reference) {
        lines.push('');
        lines.push(`**Referencia:** ${f.reference}`);
      }
      lines.push('');
      lines.push('---');
      lines.push('');
    }
  }

  // Scanner details
  if (scanResult.scanners && scanResult.scanners.length > 0) {
    lines.push('## 🔧 Detalle por Escáner');
    lines.push('');
    for (const name of scanResult.scanners) {
      const result = scanResult[name];
      if (!result) continue;
      const count = result.findings?.length || 0;
      lines.push(`- **${name}**: ${count} hallazgo(s)`);
    }
    lines.push('');
  }

  // Errors
  if (errors && errors.length > 0) {
    lines.push('## ⚠️ Errores durante el escaneo');
    lines.push('');
    for (const e of errors) {
      lines.push(`- **${e.scanner}**: ${e.error}`);
    }
    lines.push('');
  }

  // Recommendations summary
  lines.push('## 💡 Recomendaciones Prioritarias');
  lines.push('');
  const critAndHigh = findings.filter(f => f.severity === 'critical' || f.severity === 'high');
  if (critAndHigh.length === 0) {
    lines.push('No se encontraron hallazgos críticos o altos. El sitio tiene una postura de seguridad razonable.');
  } else {
    lines.push('Las siguientes acciones deben tomarse con prioridad:');
    lines.push('');
    for (let i = 0; i < Math.min(critAndHigh.length, 10); i++) {
      const f = critAndHigh[i];
      lines.push(`${i + 1}. ${SEVERITY_EMOJI[f.severity]} **${f.title}** — ${f.remediation || f.description}`);
    }
  }
  lines.push('');

  // Disclaimer
  lines.push('---');
  lines.push('');
  lines.push('> **Disclaimer:** Este reporte fue generado por un escáner automatizado. Los hallazgos deben ser validados manualmente. Un escaneo automatizado no garantiza la detección de todas las vulnerabilidades. Se recomienda complementar con pruebas de penetración profesionales.');

  return lines.join('\n');
}

export function generateCompactReport(scanResult) {
  if (!scanResult || !scanResult.findings) return 'Sin hallazgos.';

  const { target, summary, findings } = scanResult;
  const lines = [];

  lines.push(`🛡️ **Escaneo de ${target}** — ${summary?.total || 0} hallazgos`);
  if (summary) {
    const parts = [];
    if (summary.critical > 0) parts.push(`${SEVERITY_EMOJI.critical} ${summary.critical} críticos`);
    if (summary.high > 0) parts.push(`${SEVERITY_EMOJI.high} ${summary.high} altos`);
    if (summary.medium > 0) parts.push(`${SEVERITY_EMOJI.medium} ${summary.medium} medios`);
    if (summary.low > 0) parts.push(`${SEVERITY_EMOJI.low} ${summary.low} bajos`);
    if (summary.info > 0) parts.push(`${SEVERITY_EMOJI.info} ${summary.info} info`);
    lines.push(parts.join(' | '));
  }

  const top5 = findings.slice(0, 5);
  if (top5.length > 0) {
    lines.push('');
    lines.push('**Top hallazgos:**');
    for (const f of top5) {
      lines.push(`${SEVERITY_EMOJI[f.severity]} ${f.title}`);
    }
  }

  return lines.join('\n');
}

export function generateJSONReport(scanResult) {
  return {
    version: '1.0',
    generator: 'BitALCER Security Scanner',
    timestamp: new Date().toISOString(),
    target: scanResult.target,
    scope: scanResult.scope,
    summary: scanResult.summary,
    riskScore: calculateRiskScore(scanResult.summary),
    findings: scanResult.findings.map(f => ({
      severity: f.severity,
      scanner: f.scanner,
      title: f.title,
      description: f.description,
      evidence: f.evidence,
      remediation: f.remediation,
      reference: f.reference
    })),
    scanners: scanResult.scanners,
    errors: scanResult.errors,
    duration: scanResult.duration
  };
}

function groupBySeverity(findings) {
  const groups = { critical: [], high: [], medium: [], low: [], info: [] };
  for (const f of findings) {
    const sev = f.severity || 'info';
    if (groups[sev]) groups[sev].push(f);
    else groups.info.push(f);
  }
  return groups;
}

function calculateRiskScore(summary) {
  if (!summary) return { score: 0, label: 'Sin datos', bar: '' };

  const raw = (summary.critical * 40) + (summary.high * 20) + (summary.medium * 8) + (summary.low * 2) + (summary.info * 0);
  const score = Math.min(100, raw);

  let label, bar;
  if (score >= 80) { label = '🔴 Riesgo Crítico'; bar = '████████░░'; }
  else if (score >= 50) { label = '🟠 Riesgo Alto'; bar = '██████░░░░'; }
  else if (score >= 25) { label = '🟡 Riesgo Medio'; bar = '████░░░░░░'; }
  else if (score >= 5) { label = '🔵 Riesgo Bajo'; bar = '██░░░░░░░░'; }
  else { label = '🟢 Riesgo Mínimo'; bar = '░░░░░░░░░░'; }

  return { score, label, bar: `[${bar}] ${score}/100` };
}
