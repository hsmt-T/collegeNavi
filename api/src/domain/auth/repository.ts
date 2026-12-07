import type { Client, MeResponse, RegisterRequest } from '@collegenavi/schemas'

export interface AuthRepository {
  register(input: RegisterRequest, passwordHash: string): Promise<MeResponse>
  findClientByEmail(email: string): Promise<Client | null>
  findMe(clientId: number): Promise<MeResponse | null>
  createSession(jti: string, clientId: number, expiresAt: number): Promise<void>
  hasSession(jti: string, clientId: number, expiresAt: number): Promise<boolean>
  deleteSession(jti: string, clientId: number): Promise<void>
}
