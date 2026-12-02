export class MessengerError extends Error {
  constructor(code, status = 503) {
    super(code);
    this.code = code.startsWith('messenger_') ? code : `messenger_${code}`;
    this.status = status;
  }
}
