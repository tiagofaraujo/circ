import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import ProvisionalProgramme from './ProvisionalProgramme';
import Speakers2027Page from './Speakers2027Page';
import { downloadCalendar } from '../utils/programmeCalendar';

let mockLanguage = 'pt';
jest.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ language: mockLanguage }) }));
jest.mock('../utils/programmeCalendar', () => ({ downloadCalendar: jest.fn() }));
const mount = (path = '/programa#dia-09') => render(<MemoryRouter initialEntries={[path]}>
  <Routes><Route path="/programa" element={<ProvisionalProgramme />} /><Route path="/conta/programa" element={<ProvisionalProgramme />} /><Route path="/oradores/:speakerId" element={<Speakers2027Page />} /></Routes>
</MemoryRouter>);
beforeEach(() => { mockLanguage = 'pt'; localStorage.clear(); jest.clearAllMocks(); });

test('finds a nested speaker without accents and exports only the matching panel', () => {
  const { container } = mount();
  fireEvent.click(screen.getByRole('button', { name: 'Recolher painéis' }));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'marcia amaral' } });
  expect(screen.getByRole('status')).toHaveTextContent('1 sessão encontrada');
  expect(screen.getByRole('heading', { name: /Imagem 3D em trauma/ })).toBeVisible();
  expect(container.querySelector('#dia-09 details')).toHaveAttribute('open');
  fireEvent.click(screen.getByRole('button', { name: /Exportar sessões/ }));
  expect(downloadCalendar).toHaveBeenCalledWith('09', [expect.arrayContaining(['Painel de Radiologia'])], false);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'semcorrespondencia' } });
  expect(screen.getByRole('button', { name: /Exportar sessões/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
  expect(container.querySelectorAll('#dia-09 > .schedule-list > li')).toHaveLength(15);
});

test('favourites persist after remount and can be removed from a filtered agenda', () => {
  let view = mount('/programa#dia-10');
  fireEvent.click(screen.getByRole('button', { name: /Adicionar aos favoritos: Moldando/ }));
  view.unmount(); view = mount('/programa#dia-10');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Os meus favoritos' }));
  expect(view.container.querySelectorAll('#dia-10 > .schedule-list > li')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: /Remover dos favoritos: Moldando/ }));
  expect(screen.getByText(/Nenhuma sessão corresponde/)).toBeVisible();
});

test('unavailable persistence keeps favourites usable and tells the participant', () => {
  const storage = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  mount('/programa#dia-10');
  fireEvent.click(screen.getByRole('button', { name: /Adicionar aos favoritos: Moldando/ }));
  expect(screen.getByRole('button', { name: /Remover dos favoritos: Moldando/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent(/apenas enquanto esta página/);
  storage.mockRestore();
});

test('keyboard changes the programme day, and biography returns to that day', () => {
  mount('/programa#dia-08');
  const day = screen.getByRole('button', { name: /09 ABR/ });
  // Tab can focus an unselected day; arrows move relative to the focused button.
  day.focus();
  fireEvent.keyDown(day, { key: 'ArrowRight' });
  expect(screen.getByRole('button', { name: /10 ABR/ })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(day, { key: 'End' });
  expect(screen.getByRole('button', { name: /10 ABR/ })).toHaveFocus();
  fireEvent.click(screen.getByRole('link', { name: 'Andrea Rockall — ver biografia' }));
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Andrea Rockall');
  fireEvent.click(screen.getByRole('link', { name: /Voltar ao dia/ }));
  expect(screen.getByRole('button', { name: /10 ABR/ })).toHaveAttribute('aria-pressed', 'true');
});

test('print includes every day and expanded panel despite active filters, then restores screen filters', () => {
  const { container } = mount();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'marcia' } });
  fireEvent.click(screen.getByRole('button', { name: 'Recolher painéis' }));
  act(() => window.dispatchEvent(new Event('beforeprint')));
  expect(container.querySelectorAll('.schedule-day[hidden]')).toHaveLength(0);
  expect(container.querySelectorAll('#dia-09 > .schedule-list > li')).toHaveLength(15);
  expect([...container.querySelectorAll('details')].every(panel => panel.open)).toBe(true);
  act(() => window.dispatchEvent(new Event('afterprint')));
  expect(container.querySelectorAll('#dia-09 > .schedule-list > li')).toHaveLength(1);
  expect(within(container.querySelector('#dia-09')).getByText('Márcia Amaral')).toBeInTheDocument();
});

test('a search on the wrong day offers matching days without losing the query', () => {
  mount('/programa#dia-08');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'mamografia' } });
  expect(screen.getByRole('status')).toHaveTextContent('0 sessões encontradas neste dia. Também existem resultados noutros dias.');
  fireEvent.click(screen.getByRole('button', { name: /09 de abril · 1 sessão/ }));
  expect(screen.getByRole('searchbox')).toHaveValue('mamografia');
  expect(screen.getByRole('heading', { name: /IA na Mamografia/ })).toBeVisible();
  expect(screen.getByText('1 de 15 sessões')).toBeVisible();
});

test('a shared search and favourites filter survive a speaker round trip in My CIRC', () => {
  const first = mount('/conta/programa#dia-10');
  fireEvent.click(screen.getByRole('button', { name: /Adicionar aos favoritos: Moldando/ }));
  first.unmount();
  mount('/conta/programa?q=andrea&favourites=1#dia-10');
  expect(screen.getByRole('searchbox')).toHaveValue('andrea');
  expect(screen.getByRole('checkbox', { name: 'Os meus favoritos' })).toBeChecked();
  fireEvent.click(screen.getByRole('link', { name: 'Andrea Rockall — ver biografia' }));
  expect(screen.getByRole('link', { name: /Voltar ao dia/ })).toHaveAttribute('href', '/conta/programa?q=andrea&favourites=1#dia-10');
  fireEvent.click(screen.getByRole('link', { name: /Voltar ao dia/ }));
  expect(screen.getByRole('searchbox')).toHaveValue('andrea');
  expect(screen.getByRole('checkbox', { name: 'Os meus favoritos' })).toBeChecked();
  expect(screen.getByRole('button', { name: /10 ABR/ })).toHaveAttribute('aria-pressed', 'true');
});

test('moderator biographies also preserve filters and clearing them keeps the selected day', () => {
  mount('/programa?q=paula#dia-10');
  fireEvent.click(screen.getByRole('link', { name: /Paula Marques/ }));
  expect(screen.getByRole('link', { name: /Voltar ao dia/ })).toHaveAttribute('href', '/programa?q=paula#dia-10');
  fireEvent.click(screen.getByRole('link', { name: /Voltar ao dia/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.getByRole('button', { name: /10 ABR/ })).toHaveAttribute('aria-pressed', 'true');
});

test.each([
  ['pt', 'mamografia', /09 de abril · 1 sessão/, 'Congresso · Dia 1', 'Limpar filtros'],
  ['en', 'mammography', /09 April · 1 session/, 'Congress · Day 1', 'Clear filters'],
])('preserves useful keyboard focus after replacing %s search controls', (lang, query, dayLabel, heading, clearLabel) => {
  mockLanguage = lang;
  mount('/programa#dia-08');
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: query } });
  const result = screen.getByRole('button', { name: dayLabel });
  result.focus();
  fireEvent.click(result);
  expect(screen.getByRole('heading', { name: heading })).toHaveFocus();
  expect(search).toHaveValue(query);
  const clear = screen.getByRole('button', { name: clearLabel });
  clear.focus();
  fireEvent.click(clear);
  expect(search).toHaveFocus();
  expect(search).toHaveValue('');
  expect(screen.getByRole('heading', { name: heading })).toBeVisible();
});

test('returning to a programme URL without a day shows the default instead of a stale day', () => {
  function BackToInitialLocation() {
    const navigate = useNavigate();
    return <button type="button" onClick={() => navigate(-1)}>Browser history back</button>;
  }
  render(<MemoryRouter initialEntries={['/programa', '/programa#dia-10']}>
    <BackToInitialLocation />
    <ProvisionalProgramme />
  </MemoryRouter>);
  expect(screen.getByRole('button', { name: /10 ABR/ })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Browser history back' }));
  expect(screen.getByRole('button', { name: /08 ABR/ })).toHaveAttribute('aria-pressed', 'true');
});
