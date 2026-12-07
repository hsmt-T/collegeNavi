export type Identity = { clientId: number; jti: string; expiresAt: number }
export interface TokenService {
  issue(
    clientId: number,
  ): Promise<{ token: string; identity: Identity; expiresIn: number }>
  verify(token: string): Promise<Identity>
}
