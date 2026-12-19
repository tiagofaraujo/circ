import { hasParticipantPhone, isValidParticipantPhone } from './participantPhone';

test.each(['912345678', '239 123 456', '+351 912 345 678', '00351 (912) 345-678',
  '+44 7700 900123', '0049 151 23456789', '+1 (202) 555-0123', '+33 6 12 34 56 78'])
('accepts a complete Portuguese or international contact: %s', phone => {
  expect(isValidParticipantPhone(phone)).toBe(true);
});

test.each([undefined, null, '', '  ', '9145458', '+351 9145458', '+351 9123456789',
  '+44', '912abc345678', '912\n345678', '++351912345678', '+0123456789', '+1234567890123456'])
('rejects empty, incomplete or malformed contact: %s', phone => {
  expect(isValidParticipantPhone(phone)).toBe(false);
});

test('reads legacy phone fields but does not replace an explicitly invalid current number', () => {
  expect(hasParticipantPhone({ personal: { phone: '+44 7700 900123' } })).toBe(true);
  expect(hasParticipantPhone({ mobile: '', phone: '+44 7700 900123' })).toBe(false);
});
