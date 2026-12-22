import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ActivityDetail from '../ActivityDetail';

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    activityDetail: vi.fn(),
    listAgentExecutions: vi.fn(),
  },
}));

vi.mock('../../api', () => ({
  api: { activityDetail: mockApi.activityDetail, listAgentExecutions: mockApi.listAgentExecutions },
}));

vi.mock('../../agentNames', () => ({
  useAgentNames: () => ({}),
  resolveAgentName: (id: string) => id,
}));

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/agents/agent-a/activity/act-1']}>
      <Routes>
        <Route path="/agents/:agentId/activity/:activityId" element={<ActivityDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

function makeActivity(): any {
  return {
    id: 'act-1',
    agentId: 'agent-a',
    ownerId: 'owner-a',
    intent: { type: 'payment', asset: 'XLM', amount: '50', destination: 'G...', reason: 'test' },
    policyDecision: { result: 'allow', reason: 'within limit', rule: 'maxTxAmount', intent: {} as any },
    authorizationStatus: 'not_required',
    simulationResult: { success: true, fee: '100', operations: 1, warnings: [] },
    txHash: 'ca1234567890abcdef',
    status: 'confirmed',
    error: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:01:00Z',
  };
}

describe('ActivityDetail', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockApi.activityDetail.mockResolvedValue({ activity: makeActivity() });
    mockApi.listAgentExecutions.mockResolvedValue({ executions: [] });
  });

  it('renders loading state', () => {
    mockApi.activityDetail.mockReturnValue(new Promise(() => {}));
    renderDetail();
    expect(screen.getByText('Loading activity...')).toBeInTheDocument();
  });

  it('renders activity detail on success', async () => {
    mockApi.activityDetail.mockResolvedValue({ activity: makeActivity() });
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('act-1')).toBeInTheDocument();
    });
    expect(screen.getByText('payment')).toBeInTheDocument();
    expect(screen.getByText('confirmed')).toBeInTheDocument();
  });

  it('renders error state', async () => {
    mockApi.activityDetail.mockRejectedValue(new Error('API error'));
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('API error')).toBeInTheDocument();
    });
  });

  it('renders not-found when activity is null', async () => {
    mockApi.activityDetail.mockResolvedValue({ activity: null });
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('Activity not found')).toBeInTheDocument();
    });
  });

  it('calls activityDetail with correct agentId and activityId', async () => {
    mockApi.activityDetail.mockResolvedValue({ activity: makeActivity() });
    renderDetail();
    await waitFor(() => {
      expect(mockApi.activityDetail).toHaveBeenCalledWith('agent-a', 'act-1');
    });
  });

  it('renders policy decision section when present', async () => {
    mockApi.activityDetail.mockResolvedValue({ activity: makeActivity() });
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('Policy Decision')).toBeInTheDocument();
    });
    expect(screen.getByText('within limit')).toBeInTheDocument();
  });

  it('renders authorization status when present', async () => {
    mockApi.activityDetail.mockResolvedValue({ activity: makeActivity() });
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('Authorization')).toBeInTheDocument();
    });
    expect(screen.getByText('not_required')).toBeInTheDocument();
  });

  it('renders error details when activity has error', async () => {
    const activity = makeActivity();
    activity.error = 'Transaction failed: insufficient funds';
    mockApi.activityDetail.mockResolvedValue({ activity });
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('Error')).toBeInTheDocument();
    });
    expect(screen.getByText('Transaction failed: insufficient funds')).toBeInTheDocument();
  });

  it('renders LifecycleTrail at the step matching activity status', async () => {
    mockApi.activityDetail.mockResolvedValue({ activity: makeActivity() });
    const { container } = renderDetail();
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Intent lifecycle' })).toBeInTheDocument();
    });
    const current = container.querySelector('.lifecycle-step.current');
    expect(current).toHaveTextContent('Confirmation');
  });

  it('renders simulation fee in XLM alongside stroops', async () => {
    const activity = makeActivity();
    activity.simulationResult.fee = '100';
    mockApi.activityDetail.mockResolvedValue({ activity });
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('0.00001 XLM (100 stroops)')).toBeInTheDocument();
    });
  });

  it('renders 10000000 stroops simulation fee as 1 XLM', async () => {
    const activity = makeActivity();
    activity.simulationResult.fee = '10000000';
    mockApi.activityDetail.mockResolvedValue({ activity });
    renderDetail();
    await waitFor(() => {
      expect(screen.getByText('1 XLM (10000000 stroops)')).toBeInTheDocument();
    });
  });
  it('shows the execution beyond the first 50 results', async () => {
    const executions = Array.from({ length: 60 }, (_, i) => ({
      id: `exec-${String(i).padStart(2, '0')}`,
      activityId: i === 59 ? 'act-1' : `other-${i}`,
      status: 'submitted', createdAt: '2026-01-01T00:00:00Z',
    }));
    mockApi.listAgentExecutions.mockImplementation(async (_agent: string, limit: number, offset: number) => ({
      executions: executions.slice(offset, offset + limit),
      hasMore: offset + limit < executions.length,
    }));
    renderDetail();
    expect(await screen.findByText('exec-59')).toBeInTheDocument();
    expect(screen.getByText('Related Executions (1)')).toBeInTheDocument();
    expect(mockApi.listAgentExecutions).toHaveBeenCalledTimes(2);
    expect(mockApi.listAgentExecutions).toHaveBeenLastCalledWith('agent-a', 50, 50);
  });

  it('shows an explicit empty state after a complete lookup', async () => {
    mockApi.listAgentExecutions.mockResolvedValue({ executions: [], hasMore: false });
    renderDetail();
    expect(await screen.findByText('No executions exist for this activity.')).toBeInTheDocument();
    expect(screen.getByText('Related Executions (0)')).toBeInTheDocument();
  });

  it('reports a failed page as incomplete and allows retry', async () => {
    mockApi.listAgentExecutions.mockResolvedValueOnce({ executions: [{ id: 'other', activityId: 'other' }], hasMore: true })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ executions: [], hasMore: false });
    renderDetail();
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be completed');
    expect(screen.queryByText('No executions exist for this activity.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Retry lookup'));
    expect(await screen.findByText('No executions exist for this activity.')).toBeInTheDocument();
  });

  it('stops at the page bound without claiming no executions exist', async () => {
    mockApi.listAgentExecutions.mockImplementation(async (_agent: string, _limit: number, offset: number) => ({
      executions: [{ id: `other-${offset}`, activityId: 'other' }], hasMore: true,
    }));
    renderDetail();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('could not be completed'));
    expect(mockApi.listAgentExecutions).toHaveBeenCalledTimes(20);
    expect(screen.queryByText('No executions exist for this activity.')).not.toBeInTheDocument();
  });
});
