import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AnnouncementFeed from './AnnouncementFeed';
import { announcementsRequest } from '../pwa/announcements';
let mockUser = { uid: 'user' };
jest.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ language: 'pt' }) }));
jest.mock('../pwa/announcements');
beforeEach(() => { jest.clearAllMocks(); mockUser = { uid: 'user' }; });
test('all account holders can read announcements without device permission, as plain text', async () => {
  announcementsRequest.mockResolvedValue({ notifications: [{ id: 'notice', title: '<img src=x onerror=bad()>', body: 'Novo aviso', createdAt: '2026-11-21T12:00:00Z' }] });
  render(<AnnouncementFeed />);
  expect(await screen.findByText('Novo aviso')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '<img src=x onerror=bad()>' })).toBeInTheDocument();
  expect(document.querySelector('img')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar avisos' }));
  await waitFor(() => expect(announcementsRequest).toHaveBeenCalledTimes(2));
});

test('failed refresh keeps the last announcements with an explicit stale-data warning', async () => {
  announcementsRequest.mockResolvedValueOnce({ notifications: [{ id: 'notice', title: 'Aviso', body: 'Último aviso recebido', createdAt: '2026-11-21T12:00:00Z' }] }).mockRejectedValue(new Error('offline'));
  render(<AnnouncementFeed />);
  await screen.findByText('Último aviso recebido');
  expect(screen.getByText(/Última consulta/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar avisos' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('última versão carregada');
  expect(screen.getByText('Último aviso recebido')).toBeInTheDocument();
  fireEvent(window, new Event('online'));
  await waitFor(() => expect(announcementsRequest).toHaveBeenCalledTimes(3));
});

test('changing accounts never displays the previous account feed during loading', async () => {
  announcementsRequest.mockResolvedValueOnce({ notifications: [{ id: 'notice', title: 'Aviso', body: 'Aviso anterior', createdAt: '2026-11-21T12:00:00Z' }] });
  const view = render(<AnnouncementFeed />);
  await screen.findByText('Aviso anterior');
  announcementsRequest.mockReturnValue(new Promise(() => {}));
  mockUser = { uid: 'another-user' };
  view.rerender(<AnnouncementFeed />);
  expect(screen.queryByText('Aviso anterior')).not.toBeInTheDocument();
  expect(screen.queryByText(/Última consulta/)).not.toBeInTheDocument();
});
