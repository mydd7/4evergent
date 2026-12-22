import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAgentNames, resolveAgentName } from '../agentNames';
import { useApiResource } from '../useApiResource';
import type { ActivityRecord, ExecutionRecord } from '../types';
import { AgentName, Skeleton, EmptyState, IntentAmount, DetailCard, Section, StatusBadge, Address, LifecycleTrail, getLifecycleState } from '../components';

const STROOPS_PER_XLM = 10_000_000n;
const EXECUTION_PAGE_SIZE = 50;
const MAX_EXECUTION_PAGES = 20;

type RelatedExecutions = {
  key: string;
  items: ExecutionRecord[];
  state: 'loading' | 'complete' | 'incomplete';
};

function formatStroopsAsXlm(fee: string): string {
  const trimmed = fee.trim();
  if (!/^\d+$/.test(trimmed)) return trimmed;
  const stroops = BigInt(trimmed);
  const whole = stroops / STROOPS_PER_XLM;
  const frac = stroops % STROOPS_PER_XLM;
  if (frac === 0n) return whole.toString();
  const fracStr = frac.toString().padStart(7, '0').replace(/0+$/, '');
  return `${whole}.${fracStr}`;
}

export default function ActivityDetail() {
  const { agentId, activityId } = useParams<{ agentId: string; activityId: string }>();
  const navigate = useNavigate();
  const [related, setRelated] = useState<RelatedExecutions | null>(null);
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const agentNames = useAgentNames();

  const { data: activity, loading, error, reload: retry } = useApiResource<ActivityRecord | null>(
    async () => {
      const r = await api.activityDetail(agentId!, activityId!);
      return r.activity;
    },
    [agentId, activityId],
    {
      enabled: Boolean(agentId && activityId),
      errorFallback: 'Failed to load activity',
    },
  );

  useEffect(() => {
    if (!agentId || !activityId) return;
    let cancelled = false;
    const key = JSON.stringify([agentId, activityId]);
    const items = new Map<string, ExecutionRecord>();
    setRelated({ key, items: [], state: 'loading' });
    async function load() {
      let offset = 0;
      try {
        for (let page = 0; page < MAX_EXECUTION_PAGES; page++) {
          const result = await api.listAgentExecutions(agentId!, EXECUTION_PAGE_SIZE, offset);
          if (cancelled) return;
          for (const execution of result.executions) {
            if (execution.activityId === activityId) items.set(execution.id, execution);
          }
          if (!result.hasMore) {
            setRelated({ key, items: [...items.values()], state: 'complete' });
            return;
          }
          if (result.executions.length === 0) break;
          offset += result.executions.length;
        }
      } catch {
        // Preserve any matches already found and report the incomplete lookup.
      }
      if (!cancelled) setRelated({ key, items: [...items.values()], state: 'incomplete' });
    }
    void load();
    return () => { cancelled = true; };
  }, [agentId, activityId, lookupAttempt]);

  if (loading) return <Skeleton label="Loading activity..." />;
  if (error) return <EmptyState title="Failed to load activity" message={error} error={true} actionLabel="Retry" onAction={retry} />;
  if (!activity) return (
    <EmptyState title="Activity not found" message="This activity does not exist or you do not have access." />
  );

  const policyDecision = activity.policyDecision;
  const lifecycle = getLifecycleState({ kind: 'activity', record: activity });
  const currentRelated = related?.key === JSON.stringify([agentId, activityId]) ? related : null;
  const executions = currentRelated?.items ?? [];

  return (
    <section>
      <div className="page-header">
        <div>
          <h1>Activity Detail</h1>
          <p className="muted" title={agentId}>
            Agent: {agentId ? resolveAgentName(agentId, agentNames) : '-'} · Activity: {activityId?.slice(0, 8)}
          </p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate(-1)}>← Back</button>
      </div>

      <LifecycleTrail activeStep={lifecycle.activeStep} failed={lifecycle.failed} />

      <div className="detail-grid">
        <DetailCard title="Activity ID"><code>{activity.id}</code></DetailCard>
        <DetailCard title="Agent"><AgentName agentId={activity.agentId} agentNames={agentNames} showId /></DetailCard>
        <DetailCard title="Status">
          <StatusBadge status={activity.status} />
        </DetailCard>
        <DetailCard title="Intent Type">{activity.intent.type}</DetailCard>
        <DetailCard title="Amount"><IntentAmount intent={activity.intent} /></DetailCard>
        <DetailCard title="Destination">
          {activity.intent.destination
            ? <Address address={activity.intent.destination} />
            : '-'}
        </DetailCard>
        <DetailCard title="Created">{new Date(activity.createdAt).toLocaleString()}</DetailCard>
        <DetailCard title="Updated">{new Date(activity.updatedAt).toLocaleString()}</DetailCard>
      </div>

      {policyDecision && (
        <Section title="Policy Decision">
          <DetailCard title="Result">
            <span className="muted">{policyDecision.result}</span>
          </DetailCard>
          {policyDecision.reason && (
            <DetailCard title="Reason">{policyDecision.reason}</DetailCard>
          )}
          {policyDecision.rule && (
            <DetailCard title="Rule">{policyDecision.rule}</DetailCard>
          )}
        </Section>
      )}

      {activity.authorizationStatus && (
        <Section title="Authorization">
          <DetailCard title="Status">
            <span className="muted">{activity.authorizationStatus}</span>
          </DetailCard>
        </Section>
      )}

      {activity.simulationResult && (
        <Section title="Simulation">
          <DetailCard title="Success">{activity.simulationResult.success ? 'Yes' : 'No'}</DetailCard>
          {activity.simulationResult.fee && (
            <DetailCard title="Fee">
              {formatStroopsAsXlm(activity.simulationResult.fee)} XLM ({activity.simulationResult.fee} stroops)
            </DetailCard>
          )}
          {activity.simulationResult.operations && (
            <DetailCard title="Operations">{activity.simulationResult.operations}</DetailCard>
          )}
        </Section>
      )}

      {activity.error && (
        <Section title="Error">
          <DetailCard title="Details">{activity.error}</DetailCard>
        </Section>
      )}

      {activity.txHash && (
        <Section title="Transaction">
          <DetailCard title="Transaction Hash">
            <Address address={activity.txHash} />
          </DetailCard>
        </Section>
      )}

      <Section title={`Related Executions (${executions.length})`}>
        {(!currentRelated || currentRelated.state === 'loading') && <p className="muted">Loading related executions...</p>}
        {currentRelated?.state === 'complete' && executions.length === 0 && (
          <p className="muted">No executions exist for this activity.</p>
        )}
        {currentRelated?.state === 'incomplete' && (
          <p role="alert">The related execution lookup could not be completed.{' '}
            <button className="btn btn-ghost btn-sm" onClick={() => setLookupAttempt((n) => n + 1)}>Retry lookup</button>
          </p>
        )}
        {executions.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Status</th>
                <th>Created</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {executions.map((e) => (
                <tr key={e.id}>
                  <td><code>{e.id.slice(0, 8)}</code></td>
                  <td><StatusBadge status={e.status} /></td>
                  <td className="muted">{new Date(e.createdAt).toLocaleString()}</td>
                  <td>
                    <Link to={`/executions/${e.id}`} className="btn btn-ghost btn-sm">View</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </section>
  );
}
