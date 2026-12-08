// Graph Agent: adds the claim to the Relate graph, then reads the graph back to find
// connected context that one claim on its own cannot show:
//   - the other driver or car in earlier claims (and whether police charged them)
//   - panel beaters who keep quoting, and suspicious repeat patterns
//   - the same photo file used in another claim
//   - facts in the claim that no photo actually proves
// Plain code + Cypher queries, no AI guessing: the findings are exact and repeatable.
import { graphReady, syncCase, fingerprintPhotos, findConnections, caseCounts, evidenceIndex } from './graph.js';

export async function graphAgent(caseFile, log) {
  if (!graphReady()) {
    await log('Graph Agent', 'The claim graph is switched off on this computer, so I skipped the connection checks.', 'warn');
    return [];
  }
  try {
    fingerprintPhotos(caseFile);
    syncCase(caseFile);
    const n = caseCounts(caseFile.caseId) || {};
    await log('Graph Agent', `Added this claim to the graph: ${n.people || 0} people, ${n.cars || 0} cars, ${n.quotes || 0} quotations, ${n.photos || 0} photos proving ${n.proofs || 0} facts.`, 'done');

    const connections = findConnections(caseFile.caseId);
    if (!connections.length) await log('Graph Agent', 'No links to other claims, and every fact has a photo behind it.', 'done');
    for (const c of connections) await log('Graph Agent', c.text, c.warn ? 'warn' : 'done');

    caseFile.decisions = caseFile.decisions || {};
    caseFile.decisions.evidence = evidenceIndex(caseFile.caseId);
    return connections;
  } catch (error) {
    console.error('Graph Agent failed:', error);
    await log('Graph Agent', 'I could not update the claim graph this time. The rest of the claim is fine.', 'warn');
    return [];
  }
}
