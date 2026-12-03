(function (root) {
  'use strict';

  function email(value) {
    const address = String(value ?? '').trim();
    if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address)) return null;
    const at = address.lastIndexOf('@');
    return address.slice(0, at) + address.slice(at).toLowerCase();
  }

  function phone(value) {
    const input = String(value ?? '').trim();
    const digits = input.replace(/[\s().-]/g, '').replace(/^\+1/, '').replace(/^1(?=\d{10}$)/, '');
    return input.length <= 32 && /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) ? '+1' + digits : null;
  }

  function preferredChannel({ phone, email, preference }) {
    const hasPhone = Boolean(phone?.trim());
    const hasEmail = Boolean(email?.trim());
    return hasPhone && hasEmail ? preference : hasPhone ? 'phone' : hasEmail ? 'email' : null;
  }

  function profileContact(profile, loginEmail) {
    const accountEmail = email(loginEmail) || email(profile?.email);
    const customEmail = profile?.contact_email;
    const contactEmail = customEmail == null ? accountEmail : email(customEmail);
    const contactPhone = phone(profile?.phone);
    const preference = profile?.contact_preference === 'phone' ? 'phone' : 'email';
    return {
      email: contactEmail,
      phone: contactPhone,
      channel: preferredChannel({ email: contactEmail, phone: contactPhone, preference })
    };
  }

  function profileReady(profile, loginEmail) {
    return typeof profile?.prenom === 'string' && Boolean(profile.prenom.trim()) &&
      Boolean(profileContact(profile, loginEmail).channel);
  }

  // The two maintenance forms supply fixed labels, IDs and class names.
  function fieldMarkup(channel, { id, className, label, labelClass = '', required = false }) {
    const isEmail = channel === 'email';
    const type = isEmail ? 'email' : 'tel';
    return '<label for="' + id + '"' + (labelClass ? ' class="' + labelClass + '"' : '') + '>' + label +
      '</label><input class="' + className + '" id="' + id +
      '" type="' + type + '" inputmode="' + type + '" autocomplete="' + type + '" maxlength="' +
      (isEmail ? 254 : 32) + '"' + (required ? ' required' : '') + '>';
  }

  const api = { email, phone, preferredChannel, profileContact, profileReady, fieldMarkup };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GreazContact = api;
})(globalThis);
