import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from './auth';
import { Badge, fmtBytes, fmtNum, money } from './ui';
import { Login } from './pages/AccountFlows';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });

describe('formatters', () => {
  it('formats numbers without trailing zeros and keeps undefined explicit', () => {
    expect(fmtNum(0.1249)).toBe('0.1249');
    expect(fmtNum(0.5)).toBe('0.5');
    expect(fmtNum(1)).toBe('1');
    expect(fmtNum(null)).toBe('—');
  });
  it('formats sizes and money', () => {
    expect(fmtBytes(2048)).toBe('2 KB');
    expect(fmtBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(money(4999, 'INR')).toContain('4,999');
  });
  it('labels an undefined metric as "Not available", never as a pass', () => {
    render(<Badge value="NotAvailable" />);
    expect(screen.getByText('Not available')).toBeTruthy();
    expect(screen.queryByText('Pass')).toBeNull();
  });
});

describe('login with two-step verification', () => {
  function mockFetch(handlers: Record<string, { status: number; body: unknown }>) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const h = handlers[url];
      return { status: h.status, ok: h.status < 300, text: async () => JSON.stringify(h.body) };
    }));
  }
  const renderLogin = () => render(<MemoryRouter><AuthProvider><Login /></AuthProvider></MemoryRouter>);

  it('shows the second step instead of a session when the server asks for MFA, without storing a token', async () => {
    mockFetch({ '/api/auth/login': { status: 200, body: { mfaRequired: true, ticket: 'ticket-123' } } });
    renderLogin();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password-123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Two-step verification' })).toBeTruthy());
    expect(sessionStorage.getItem('fa_token')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }));
    expect(screen.getByLabelText('Recovery code')).toBeTruthy();
  });

  it('shows a generic error for bad credentials', async () => {
    mockFetch({ '/api/auth/login': { status: 401, body: { error: 'Invalid email or password.' } } });
    renderLogin();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-wrong-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Invalid email or password.'));
  });
});
