import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { BrowserRouter, MemoryRouter, useLocation } from 'react-router-dom';
import ProvisionalProgramme from './ProvisionalProgramme';

let mockLanguage = 'pt';
jest.mock('../context/LanguageContext', () => ({ useLanguage: () => ({ language: mockLanguage }) }));
const mount = () => render(<BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><ProvisionalProgramme /></BrowserRouter>);
const rows = (container, day) => Array.from(container.querySelector(`#dia-${day} > .schedule-list`).children);
const summary = row => [row.querySelector('.schedule-time')?.textContent, row.querySelector('h3')?.textContent];
const speakerNames = row => Array.from(row.querySelectorAll('.schedule-speaker strong'), name => name.textContent);

function expectSpeakerWithoutBiography(row, name, initials) {
  const card = within(row).getByText(name, { exact: true }).closest('.schedule-speaker');
  expect(card).toBeVisible();
  expect(card.closest('a')).toBeNull();
  expect(within(card).queryByRole('link')).not.toBeInTheDocument();
  expect(card.querySelector('.schedule-speaker__initials')).toHaveTextContent(initials);
  return card;
}

const additionsPT = [
  ['16:15–17:00', 'Painel de Mamografia — Inteligência Artificial, Intervenção e Diagnóstico Avançado'],
  ['17:00–17:45', 'Coffee break'],
  ['17:45–18:30', 'Radiologia de Intervenção'],
  ['18:30–19:00', 'Momento cultural e de animação'],
  ['20:00', 'Jantar de convívio'],
];

beforeEach(() => {
  mockLanguage = 'pt';
  window.history.replaceState({}, '', '/programa#dia-09');
});
afterEach(() => { window.history.replaceState({}, '', '/'); });

test('publishes the afternoon programme after the existing photon-counting CT panel', () => {
  const { container } = mount();
  const day = container.querySelector('#dia-09');
  expect(day).toBeVisible();
  expect(rows(container, '09')).toHaveLength(15);
  expect(summary(rows(container, '09')[9])).toEqual(['15:05–16:05', 'Painel Internacional de TC por Contagem de Fotões']);
  expect(rows(container, '09').slice(-5).map(summary)).toEqual(additionsPT);
  for (const row of rows(container, '09').slice(-4)) {
    expect(row).toBeVisible();
    expect(row.querySelector('details, a, iframe')).toBeNull();
    expect(row.querySelector('h3')).toBeVisible();
  }
  expect(within(day).getByText('15 sessões')).toBeInTheDocument();
});

test('retains the existing visual distinction for breaks and cultural or social activities', () => {
  const { container } = mount();
  const added = rows(container, '09').slice(-5);
  for (const index of [1, 3, 4]) expect(added[index]).toHaveClass('schedule-row--practical');
  for (const index of [0, 2]) expect(added[index]).not.toHaveClass('schedule-row--practical');
  expect(added[4].querySelector('.schedule-time')).toHaveTextContent(/^20:00$/);
  expect(added[4].querySelector('.schedule-content').textContent).toBe('Jantar de convívio');
});

test('includes the same afternoon schedule in the English programme', () => {
  mockLanguage = 'en';
  const { container } = mount();
  expect(rows(container, '09').slice(-5).map(summary)).toEqual([
    ['16:15–17:00', 'Mammography panel — Artificial intelligence, intervention and advanced diagnosis'],
    ['17:00–17:45', 'Coffee break'],
    ['17:45–18:30', 'Interventional Radiology'],
    ['18:30–19:00', 'Cultural programme and entertainment'],
    ['20:00', 'Congress dinner'],
  ]);
});

test.each([
  ['pt', 'Fundação Champalimaud', 'ver biografia'],
  ['en', 'Champalimaud Foundation', 'view biography'],
])('includes the three documented mammography presentations in %s', (language, institution, biographyLabel) => {
  mockLanguage = language;
  const { container } = mount();
  const panel = rows(container, '09').at(-5);
  expect(within(panel).getByRole('link', { name: 'Amélia Estêvão' })).toHaveAttribute('href', '/oradores/amelia-estevao');
  const [aiTalk, stereotaxis, contrast] = panel.querySelector('.schedule-sublist').children;
  expect(Array.from(panel.querySelectorAll('.schedule-sublist .schedule-time'), time => time.textContent))
    .toEqual(['16:15–16:25', '16:25–16:45', '16:45–16:55']);
  const ritaSantiago = within(aiTalk).getByRole('link', { name: `Rita Santiago — ${biographyLabel}` });
  expect(ritaSantiago).toHaveAttribute('href', '/oradores/rita-santiago');
  expect(ritaSantiago.querySelector('img')).toHaveAttribute('src', '/speakers/rita-santiago.png');
  expect(ritaSantiago).toHaveTextContent(institution);
  expect(aiTalk).not.toHaveTextContent(/a confirmar|to be confirmed/);
  expect(speakerNames(stereotaxis)).toEqual(['Sandra Rodrigues', 'Francisca Rodrigues', 'Filipa Oliveira']);
  const francisca = within(stereotaxis).getByRole('link', { name: `Francisca Rodrigues — ${biographyLabel}` });
  expect(francisca).toHaveAttribute('href', '/oradores/francisca-rodrigues');
  expect(francisca.querySelector('img')).toHaveAttribute('src', '/speakers/francisca-rodrigues.jpg');
  expect(francisca).toHaveTextContent('ULS Coimbra');
  const filipa = within(stereotaxis).getByRole('link', { name: `Filipa Oliveira — ${biographyLabel}` });
  expect(filipa).toHaveAttribute('href', '/oradores/filipa-oliveira');
  expect(filipa.querySelector('img')).toHaveAttribute('src', '/speakers/filipa-oliveira.jpg');
  expect(speakerNames(contrast)).toEqual(['Rita Baptista']);
  const rita = within(contrast).getByRole('link', { name: `Rita Baptista — ${biographyLabel}` });
  expect(rita).toHaveAttribute('href', '/oradores/rita-baptista');
  expect(rita.querySelector('img')).toHaveAttribute('src', '/speakers/rita-baptista.jpg');
  expect(rita).toHaveTextContent('ULS da Lezíria');
});

test.each([
  ['pt', 'ver biografia', 'Neurorradiologia de Intervenção da ULS Coimbra'],
  ['en', 'view biography', 'Interventional Neuroradiology, ULS Coimbra'],
])('shows ordered individual speaker cards and course faculty in %s', (language, biographyLabel, neuroradiology) => {
  mockLanguage = language;
  const { container } = mount();
  const [radiographyPanel, mriPanel] = rows(container, '09').filter(row =>
    /Radiography panel|Painel de Radiologia|ULS Coimbra MRI panel|Painel de RM da ULS Coimbra/.test(row.querySelector('h3')?.textContent || ''));
  const [loopX, trauma, spine] = radiographyPanel.querySelector('.schedule-sublist').children;
  expect(speakerNames(loopX)).toEqual(['Ana Rita Vaz']);
  const ana = within(loopX).getByRole('link', { name: `Ana Rita Vaz — ${biographyLabel}` });
  expect(ana).toHaveAttribute('href', '/oradores/ana-rita-vaz');
  expect(ana.querySelector('.schedule-speaker__initials')).toHaveTextContent('ARV');
  expect(ana.querySelector('img')).toBeNull();
  expect(ana).toHaveTextContent('ULS Coimbra');
  expect(speakerNames(trauma)).toEqual(['Filipa Martins', 'Diana Santos', 'Adriana Marques', 'Márcia Amaral']);
  const diana = within(trauma).getByRole('link', { name: `Diana Santos — ${biographyLabel}` });
  expect(diana).toHaveAttribute('href', '/oradores/diana-santos');
  expect(diana.querySelector('img')).toHaveAttribute('src', '/speakers/diana-carvalho.jpg');
  expect(speakerNames(spine)).toEqual(['Michael Fuller']);
  const mriTalks = Array.from(mriPanel.querySelector('.schedule-sublist').children);
  expect(mriTalks.map(speakerNames)).toEqual([
    ['Rui Pedro Faria Pais', 'Paula Marques'],
    ['Amélia Estêvão', 'Diana Carvalho'],
    ['Célia Antunes', 'Bruno Esteves'],
  ]);
  expectSpeakerWithoutBiography(mriTalks[0], 'Rui Pedro Faria Pais', 'RP');
  const dianaCarvalho = within(mriTalks[1]).getByRole('link', { name: `Diana Carvalho — ${biographyLabel}` });
  expect(dianaCarvalho).toHaveAttribute('href', '/oradores/diana-carvalho');
  expect(dianaCarvalho.querySelector('img')).toHaveAttribute('src', '/speakers/diana-carvalho-2027.jpg');
  const celia = within(mriTalks[2]).getByRole('link', { name: `Célia Antunes — ${biographyLabel}` });
  expect(celia).toHaveAttribute('href', '/oradores/celia-antunes');
  expect(celia.querySelector('.schedule-speaker__initials')).toHaveTextContent('CA');
  const ctPanel = rows(container, '09')[9];
  const kristen = within(ctPanel).getByRole('link', { name: `Kristen Burke — ${biographyLabel}` });
  expect(kristen).toHaveAttribute('href', '/oradores/kristen-burke');
  expect(kristen.querySelector('img')).toHaveAttribute('src', '/speakers/kristen-burke.jpg');
  expect(kristen).toHaveTextContent('Brigham and Women’s Hospital · Mass General Brigham');
  expect(within(ctPanel).queryByText(language === 'en' ? 'Biography pending' : 'Biografia pendente')).not.toBeInTheDocument();
  fireEvent.click(container.querySelector('button[aria-controls="dia-08"]'));
  const [morning, afternoon] = rows(container, '08');
  expect(speakerNames(morning)).toEqual(['Daniel Leitão']);
  const daniel = within(morning).getByRole('link', { name: `Daniel Leitão — ${biographyLabel}` });
  expect(daniel).toHaveAttribute('href', '/oradores/daniel-leitao');
  expect(daniel.querySelector('img')).toHaveAttribute('src', '/speakers/daniel-leitao.jpg');
  expect(daniel).toHaveTextContent('Siemens Healthineers');
  expect(speakerNames(afternoon)).toEqual(['Ricardo Veiga']);
  const ricardo = within(afternoon).getByText('Ricardo Veiga', { exact: true }).closest('.schedule-speaker');
  expect(ricardo).toBeVisible();
  expect(ricardo.closest('a')).toBeNull();
  expect(within(ricardo).queryByRole('link')).not.toBeInTheDocument();
  expect(ricardo.querySelector('img')).toHaveAttribute('src', '/speakers/ricardo-veiga.png');
  expect(ricardo).toHaveTextContent(neuroradiology);
  fireEvent.click(container.querySelector('button[aria-controls="dia-10"]'));
  const day10 = container.querySelector('#dia-10');
  expect(within(day10).queryByRole('heading', { name: /mamografia|mammography/i })).not.toBeInTheDocument();
  const [, , sustainability, , ai, safety, digitalTwinning, , quoVadis] = rows(container, '10');
  expect(speakerNames(sustainability)).toEqual(['Andrea Rockall', 'Rui Lopes']);
  const andrea = within(sustainability).getByRole('link', { name: `Andrea Rockall — ${biographyLabel}` });
  expect(andrea).toHaveAttribute('href', '/oradores/andrea-rockall');
  expect(andrea.querySelector('img')).toHaveAttribute('src', '/speakers/andrea-rockall.jpg');
  expect(within(sustainability).getByRole('link', { name: `Rui Lopes — ${biographyLabel}` }))
    .toHaveTextContent('ULS Médio Tejo');
  expect(sustainability.querySelector('.schedule-moderators')).toHaveTextContent('Luís Semedo');
  expect(ai.querySelector('.schedule-moderators')).toHaveTextContent('Nuno Pereira da Silva');
  expect(speakerNames(safety)).toEqual(['Toby Gilk', 'Bill Faulkner', 'Kris Seitz']);
  expect(speakerNames(digitalTwinning)).toEqual(['Julien Greggio']);
  expect(speakerNames(quoVadis)).toEqual(['Joana Madureira', 'Graciano Paulo']);
  const ethicsTalk = quoVadis.querySelector('.schedule-sublist').children[1];
  const graciano = within(ethicsTalk).getByRole('link', { name: `Graciano Paulo — ${biographyLabel}` });
  expect(graciano).toHaveAttribute('href', '/oradores/graciano-paulo');
  expect(graciano.querySelector('img')).toHaveAttribute('src', '/speakers/graciano-paulo.jpg');
  expect(graciano).toHaveTextContent(language === 'en' ? 'President of ESTeSC' : 'Presidente da ESTeSC');
  expect(day10).not.toHaveTextContent('Vitor Silva');
  expect(safety.querySelector('.schedule-moderators')).toHaveTextContent(
    `Samuel Oliveira (Everything MRI · OMRIA) ${language === 'en' ? 'and' : 'e'} Julien Greggio (Everything MRI)`);
  expect(digitalTwinning.querySelector('.schedule-moderators')).toHaveTextContent(
    `${language === 'en' ? 'Moderation: Ricardo Grunho and' : 'Moderação: Ricardo Grunho e'} Paula Marques (ULS Coimbra)`);
  expect(digitalTwinning.querySelector('.schedule-moderators')).not.toHaveTextContent(/Samuel|undefined/);
  const joana = within(quoVadis).getByRole('link', { name: `Joana Madureira — ${biographyLabel}` });
  expect(joana).toHaveAttribute('href', '/oradores/joana-madureira');
  expect(joana.querySelector('img')).toHaveAttribute('src', '/speakers/joana-madureira.jpg');
});

test('preserves day navigation, the provisional notice and the remaining schedule', () => {
  const { container } = mount();
  fireEvent.click(container.querySelector('button[aria-controls="dia-08"]'));
  expect(container.querySelector('#dia-08')).toBeVisible();
  expect(rows(container, '08')).toHaveLength(2);
  expect(rows(container, '08').map(row => row.querySelector('.schedule-time').textContent)).toEqual(['09:00–13:00', '14:00–18:00']);
  fireEvent.click(container.querySelector('button[aria-controls="dia-10"]'));
  expect(container.querySelector('#dia-10')).toBeVisible();
  expect(rows(container, '10')).toHaveLength(11);
  expect(summary(rows(container, '10')[1])).toEqual(['10:00–12:00', 'Comunicações Livres']);
  expect(summary(rows(container, '10')[2])).toEqual(['12:00–13:00', 'Moldando um futuro sustentável para a Radiologia']);
  expect(summary(rows(container, '10')[4])).toEqual(['14:15–15:00', 'Inteligência Artificial em Radiologia']);
  expect(summary(rows(container, '10')[7])).toEqual(['17:00', 'Coffee break']);
  expect(summary(rows(container, '10')[8])).toEqual(['17:30–18:10', 'Quo Vadis Radiologia']);
  expect(rows(container, '10').slice(-2).map(summary)).toEqual([
    ['18:20', 'Entrega de Prémios'],
    ['18:30', 'Sessão de Encerramento'],
  ]);
  fireEvent.click(container.querySelector('button[aria-controls="dia-09"]'));
  expect(window.location.hash).toBe('#dia-09');
  expect(rows(container, '09').slice(-5).map(summary)).toEqual(additionsPT);
  expect(container.querySelector('.schedule-status')).toHaveTextContent('Provisório');
  expect(container.querySelector('.schedule-notice')).toHaveTextContent('Programa sujeito a alterações.');
});

test.each([
  ['pt', 'Moderadores', 'Conhecer os moderadores'],
  ['en', 'Moderators', 'Meet the moderators'],
])('links the programme to the moderators directory in %s', (language, title, linkName) => {
  mockLanguage = language;
  mount();
  expect(screen.getByRole('link', { name: linkName })).toHaveAttribute('href', '/oradores#moderadores');
  expect(screen.queryByRole('region', { name: title })).not.toBeInTheDocument();
  const joana = screen.getByRole('link', { name: /Joana Santos/ });
  expect(joana).toHaveAttribute('href', '/oradores/joana-santos');
  expect(joana.closest('.schedule-moderators')).toHaveTextContent(/Joana Santos.*Raquel Reis/);
});

test('redirects the previous moderators bookmark to the directory', () => {
  function ProgrammeOrLocation() {
    const { pathname, hash } = useLocation();
    return pathname === '/programa' ? <ProvisionalProgramme /> : <p>{pathname}{hash}</p>;
  }
  render(<MemoryRouter initialEntries={['/programa#moderadores']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <ProgrammeOrLocation />
  </MemoryRouter>);
  expect(screen.getByText('/oradores#moderadores')).toBeVisible();
});
