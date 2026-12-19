import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { loadParticipantProfileResult, saveParticipantProfile } from '../auth/profileStore';
import { useUlsEligibility } from '../auth/ulsEligibilityStore';
import ParticipantProfileFirebasePage from './ParticipantProfileFirebasePage';

jest.mock('../auth/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../auth/profileStore', () => ({
  loadParticipantProfileResult: jest.fn(),
  saveParticipantProfile: jest.fn(),
}));
jest.mock('../auth/ulsEligibilityStore', () => ({ useUlsEligibility: jest.fn() }));
jest.mock('../context/LanguageContext', () => ({
  useLanguage: () => ({ language: mockLanguage }),
}));

let mockLanguage = 'pt';

const PROFILE = {
  name: 'Nome Antigo',
  mobile: '+351 912 345 678',
  email: 'pilot@example.test',
  country: 'Portugal',
  profession: 'radiographer',
  billingCountry: 'Portugal',
};

beforeEach(() => {
  mockLanguage = 'pt';
  jest.clearAllMocks();
  useAuth.mockReturnValue({
    user: { uid: 'participant', email: PROFILE.email, displayName: PROFILE.name, photoURL: '' },
    updateDisplayName: jest.fn().mockResolvedValue(undefined),
  });
  useUlsEligibility.mockReturnValue({ status: 'ready', verified: false, confirmedAbsent: true });
  loadParticipantProfileResult.mockResolvedValue({ source: 'firestore', remoteAvailable: true, profile: PROFILE });
  saveParticipantProfile.mockImplementation(async (_, profile) => ({ ...profile, __remoteSaved: true }));
});

function show() {
  return render(<MemoryRouter><ParticipantProfileFirebasePage /></MemoryRouter>);
}

test.each(['', '9145458', '+351 9145458'])('cannot save an empty or incomplete phone (%s)', async mobile => {
  loadParticipantProfileResult.mockResolvedValue({ remoteAvailable: true, profile: { ...PROFILE, mobile } });
  show();
  const phone = await screen.findByLabelText('Número de telefone *');
  expect(phone).toBeRequired();
  fireEvent.submit(phone.closest('form'));
  expect(saveParticipantProfile).not.toHaveBeenCalled();
  expect(phone).toHaveFocus();
  expect(phone).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent('Indique um número de telefone válido');
});

test('an international participant can correct the phone and save in English', async () => {
  mockLanguage = 'en';
  loadParticipantProfileResult.mockResolvedValue({ remoteAvailable: true, profile: { ...PROFILE, mobile: '' } });
  show();
  const phone = await screen.findByLabelText('Phone number *');
  fireEvent.change(phone, { target: { value: '+44 7700 900123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
  expect(await screen.findByText('Saved to the database.')).toBeInTheDocument();
  expect(saveParticipantProfile).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ mobile: '+44 7700 900123' }));
});

test('reports an Auth sync warning without claiming the Firestore save failed', async () => {
  const updateDisplayName = jest.fn().mockRejectedValue(new Error('auth/reload-failed'));
  useAuth.mockReturnValue({
    user: {
      uid: 'pilot',
      email: 'pilot@example.test',
      displayName: 'Nome Antigo',
      photoURL: '',
    },
    updateDisplayName,
  });
  useUlsEligibility.mockReturnValue({
    status: 'ready',
    verified: false,
    confirmedAbsent: true,
  });
  loadParticipantProfileResult.mockResolvedValue({ source: 'firestore', remoteAvailable: true, profile: PROFILE });
  saveParticipantProfile.mockResolvedValue({
    ...PROFILE,
    name: 'Nome Novo',
    __remoteSaved: true,
  });

  render(
    <MemoryRouter>
      <ParticipantProfileFirebasePage />
    </MemoryRouter>
  );

  const nameInput = await screen.findByLabelText('Nome completo *');
  fireEvent.change(nameInput, { target: { value: 'Nome   Novo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar dados' }));

  expect(await screen.findByText(/O perfil foi guardado, mas não foi possível sincronizar o nome da conta/i))
    .toBeInTheDocument();
  expect(screen.getByText('Guardado na base de dados.')).toBeInTheDocument();
  expect(updateDisplayName).toHaveBeenCalledWith('Nome Novo');
  expect(nameInput).toHaveValue('Nome Novo');
});

test('identifies the fiscal minimums and formats without using overall profile completion as a payment gate', async () => {
  show();
  const name = await screen.findByLabelText('Nome completo *');
  expect(name).toHaveAttribute('aria-required', 'true');
  expect(name).toHaveAttribute('minlength', '5');
  expect(name).toHaveAttribute('maxlength', '200');
  ['N.º de contribuinte / NIF português *', 'Morada *', 'Código postal *', 'Localidade *', 'País de faturação *'].forEach(label => {
    const field = screen.getByLabelText(label);
    expect(field).toHaveAttribute('aria-required', 'true');
    expect(field).not.toHaveAttribute('required');
  });
  expect(screen.getByLabelText('Morada *')).toHaveAttribute('maxlength', '250');
  expect(screen.getByLabelText('Localidade *')).toHaveAttribute('maxlength', '100');
  expect(screen.getByText(/A percentagem de conclusão global.*não é o critério para poder pagar/)).toBeInTheDocument();
  expect(screen.getByText(/NIF português com 9 dígitos.*validado pelo servidor/)).toBeInTheDocument();
  expect(screen.getByText(/Formato português: 0000-000/)).toBeInTheDocument();
  expect(screen.getByLabelText('País de faturação *')).toHaveValue('PT');
  expect(screen.getByText(/São aceites identificações fiscais e códigos postais estrangeiros/)).toBeInTheDocument();
});

test('English participants can save foreign billing without a Portuguese NIF and return to strict Portuguese fields', async () => {
  mockLanguage = 'en';
  show();
  await screen.findByLabelText('Full name *');
  fireEvent.change(screen.getByLabelText('Billing country *'), { target: { value: 'GB' } });
  const tax = screen.getByLabelText('Tax identifier (optional)');
  expect(tax).toHaveAttribute('inputmode', 'text');
  expect(tax).toHaveAttribute('aria-required', 'false');
  expect(screen.queryByLabelText('Portuguese tax number / NIF *')).not.toBeInTheDocument();
  expect(screen.queryByText(/Portuguese format: 0000-000/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Postal code (if applicable)'), { target: { value: 'SW1A 1AA' } });
  fireEvent.change(screen.getByLabelText('Address *'), { target: { value: '1 Test Street' } });
  fireEvent.change(screen.getByLabelText('City *'), { target: { value: 'London' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
  await waitFor(() => expect(saveParticipantProfile).toHaveBeenCalled());
  expect(saveParticipantProfile.mock.calls[0][1]).toMatchObject({ billingCountry: 'GB', taxNumber: '', billingPostalCode: 'SW1A 1AA', billingCity: 'London' });
  fireEvent.change(screen.getByLabelText('Billing country *'), { target: { value: 'PT' } });
  expect(screen.getByLabelText('Portuguese tax number / NIF *')).toHaveAttribute('aria-required', 'true');
  expect(screen.getByLabelText('Postal code *')).toHaveAttribute('aria-required', 'true');
});

test('a saved legacy foreign country name selects its canonical country and retains the local tax identifier', async () => {
  loadParticipantProfileResult.mockResolvedValue({ source: 'firestore', remoteAvailable: true,
    profile: { ...PROFILE, billingCountry: 'United Kingdom', taxNumber: 'GB123456789' } });
  show();
  expect(await screen.findByLabelText('País de faturação *')).toHaveValue('GB');
  expect(screen.getByLabelText('Identificação fiscal (opcional)')).toHaveValue('GB123456789');
});

test('keeps billing entity and unrelated personal and professional data optional', async () => {
  show(); await screen.findByLabelText('Nome completo *');
  const billingName = screen.getByLabelText(/Nome \/ entidade para faturação \(opcional\)/);
  expect(billingName).not.toBeRequired();
  expect(billingName).toHaveAttribute('maxlength', '180');
  expect(billingName).toHaveAttribute('placeholder', PROFILE.name);
  ['Data de nascimento', 'Sexo / género', 'País de residência', 'Profissão', 'Instituição / organização', 'N.º de cédula profissional'].forEach(label => {
    expect(screen.getByLabelText(label)).not.toBeRequired();
  });
});

test('can save a partial profile with an unfinished NIF and blank optional billing name', async () => {
  show(); await screen.findByLabelText('Nome completo *');
  fireEvent.change(screen.getByLabelText('N.º de contribuinte / NIF português *'), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar dados' }));
  expect(await screen.findByText('Guardado na base de dados.')).toBeInTheDocument();
  expect(saveParticipantProfile).toHaveBeenCalledWith(expect.objectContaining({ uid: 'participant' }), expect.objectContaining({
    name: PROFILE.name, taxNumber: '123', billingName: '', billingAddress: '', billingPostalCode: '', billingCity: '',
  }));
  expect(useAuth().updateDisplayName).not.toHaveBeenCalled();
});

test('preserves the verified ULS name lock while saving the remaining profile fields', async () => {
  useUlsEligibility.mockReturnValue({ status: 'ready', verified: true, confirmedAbsent: false });
  show();
  const name = await screen.findByLabelText('Nome completo *');
  expect(name).toHaveAttribute('readonly');
  expect(name).toHaveAttribute('aria-readonly', 'true');
  expect(screen.getByText(/Bloqueado após a correspondência ULS Coimbra/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Localidade *'), { target: { value: 'Coimbra' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar dados' }));
  await screen.findByText('Guardado na base de dados.');
  expect(saveParticipantProfile).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ name: PROFILE.name, billingCity: 'Coimbra' }));
});

test('blocks editing when Firestore is unavailable even if a cached profile exists', async () => {
  loadParticipantProfileResult.mockResolvedValue({
    source: 'cache', remoteAvailable: false, profile: { ...PROFILE, name: 'Nome em cache' },
  });
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível confirmar o perfil guardado.');
  expect(screen.queryByLabelText('Nome completo *')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Guardar dados' })).not.toBeInTheDocument();
  expect(saveParticipantProfile).not.toHaveBeenCalled();
});

test('retries a failed profile read without saving or replacing billing details', async () => {
  loadParticipantProfileResult
    .mockResolvedValueOnce({ source: 'unavailable', remoteAvailable: false, profile: PROFILE })
    .mockResolvedValueOnce({ source: 'firestore', remoteAvailable: true, profile: PROFILE });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));
  expect(await screen.findByLabelText('Nome completo *')).toHaveValue(PROFILE.name);
  expect(loadParticipantProfileResult).toHaveBeenCalledTimes(2);
  expect(saveParticipantProfile).not.toHaveBeenCalled();
});

test('shows a recoverable error if the profile reader rejects', async () => {
  loadParticipantProfileResult.mockRejectedValueOnce(new Error('network-failure'))
    .mockResolvedValueOnce({ source: 'empty', remoteAvailable: true, profile: PROFILE });
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Nenhuma alteração foi efetuada.');
  fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  expect(await screen.findByLabelText('Nome completo *')).toBeInTheDocument();
  expect(loadParticipantProfileResult).toHaveBeenCalledTimes(2);
});

test('does not expose or save the previous account’s billing fields after switching users', async () => {
  const firstUser = { uid: 'first', email: 'first@example.test', displayName: 'Primeira Pessoa' };
  const secondUser = { uid: 'second', email: 'second@example.test', displayName: 'Segunda Pessoa' };
  let resolveSecond;
  loadParticipantProfileResult.mockImplementation((currentUser) => currentUser.uid === 'first'
    ? Promise.resolve({
      source: 'firestore', remoteAvailable: true,
      profile: {
        name: 'Primeira Pessoa', email: firstUser.email, mobile: '+351 912 345 678',
        taxNumber: '123456789', billingAddress: 'Rua Privada',
        billingPostalCode: '3000-000', billingCity: 'Coimbra',
      },
    })
    : new Promise((resolve) => { resolveSecond = resolve; }));
  const updateDisplayName = jest.fn().mockResolvedValue(undefined);
  useAuth.mockReturnValue({ user: firstUser, updateDisplayName });
  const view = show();

  expect(await screen.findByLabelText('Morada *')).toHaveValue('Rua Privada');

  useAuth.mockReturnValue({ user: secondUser, updateDisplayName });
  view.rerender(<MemoryRouter><ParticipantProfileFirebasePage /></MemoryRouter>);
  // No private billing data may appear while the new account is loading.
  expect(screen.queryByLabelText('Morada *')).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('A carregar perfil…');

  await act(async () => {
    resolveSecond({
      source: 'firestore', remoteAvailable: true,
      profile: { name: 'Segunda Pessoa', email: secondUser.email },
    });
  });
  expect(await screen.findByLabelText('Nome completo *')).toHaveValue('Segunda Pessoa');
  expect(screen.getByLabelText('Morada *')).toHaveValue('');
  expect(screen.getByLabelText('N.º de contribuinte / NIF português *')).toHaveValue('');
  expect(screen.getByLabelText('Código postal *')).toHaveValue('');
  expect(screen.getByLabelText('Localidade *')).toHaveValue('');
  expect(screen.getByLabelText('Número de telefone *')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Número de telefone *'), { target: { value: '+44 7700 900123' } });

  fireEvent.click(screen.getByRole('button', { name: 'Guardar dados' }));
  await waitFor(() => expect(saveParticipantProfile).toHaveBeenCalledWith(
    expect.objectContaining({ uid: 'second' }),
    expect.objectContaining({
      email: secondUser.email, taxNumber: '', billingAddress: '',
      billingPostalCode: '', billingCity: '',
    })
  ));
});

test('ignores an old account save response after the participant changes', async () => {
  const firstUser = { uid: 'old', email: 'old@example.test', displayName: 'Conta Antiga' };
  const secondUser = { uid: 'new', email: 'new@example.test', displayName: 'Conta Atual' };
  loadParticipantProfileResult.mockImplementation(async (currentUser) => ({
    source: 'firestore', remoteAvailable: true,
    profile: currentUser.uid === 'old'
      ? { name: 'Conta Antiga', email: firstUser.email, mobile: '+351 912 345 678', billingAddress: 'Morada privada' }
      : { name: 'Conta Atual', email: secondUser.email },
  }));
  let resolveOldSave;
  saveParticipantProfile.mockImplementationOnce(() => new Promise((resolve) => { resolveOldSave = resolve; }));
  const updateDisplayName = jest.fn().mockResolvedValue(undefined);
  useAuth.mockReturnValue({ user: firstUser, updateDisplayName });
  const view = show();
  expect(await screen.findByLabelText('Morada *')).toHaveValue('Morada privada');

  fireEvent.click(screen.getByRole('button', { name: 'Guardar dados' }));
  expect(saveParticipantProfile).toHaveBeenCalledTimes(1);

  useAuth.mockReturnValue({ user: secondUser, updateDisplayName });
  view.rerender(<MemoryRouter><ParticipantProfileFirebasePage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByLabelText('Nome completo *')).toHaveValue('Conta Atual'));
  expect(screen.getByLabelText('Morada *')).toHaveValue('');

  await act(async () => {
    resolveOldSave({ name: 'Conta Antiga', email: firstUser.email, billingAddress: 'Morada privada' });
  });
  expect(screen.getByLabelText('Nome completo *')).toHaveValue('Conta Atual');
  expect(screen.getByLabelText('Morada *')).toHaveValue('');
  expect(screen.queryByText('Guardado na base de dados.')).not.toBeInTheDocument();
  expect(updateDisplayName).not.toHaveBeenCalled();
});
