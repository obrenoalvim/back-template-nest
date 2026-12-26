import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';

describe('AuthService', () => {
  let prisma: jest.Mocked<
    Pick<
      PrismaService,
      | 'user'
      | 'verificationToken'
      | 'passwordResetToken'
      | 'refreshToken'
      | '$transaction'
    >
  >;
  let emailService: jest.Mocked<EmailService>;
  let jwtService: jest.Mocked<JwtService>;
  let config: jest.Mocked<ConfigService>;
  let service: AuthService;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      } as unknown as PrismaService['user'],
      verificationToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        delete: jest.fn(),
      } as unknown as PrismaService['verificationToken'],
      passwordResetToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        delete: jest.fn(),
      } as unknown as PrismaService['passwordResetToken'],
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      } as unknown as PrismaService['refreshToken'],
      $transaction: jest.fn((ops: unknown[]) =>
        Promise.all(ops as Promise<unknown>[]),
      ),
    } as unknown as jest.Mocked<
      Pick<
        PrismaService,
        | 'user'
        | 'verificationToken'
        | 'passwordResetToken'
        | 'refreshToken'
        | '$transaction'
      >
    >;

    emailService = {
      sendVerificationEmail: jest.fn(),
      sendPasswordResetEmail: jest.fn(),
    } as unknown as jest.Mocked<EmailService>;

    jwtService = {
      sign: jest.fn().mockReturnValue('signed-jwt'),
    } as unknown as jest.Mocked<JwtService>;

    config = {
      get: jest.fn().mockReturnValue(30),
    } as unknown as jest.Mocked<ConfigService>;

    (prisma.refreshToken.create as jest.Mock).mockResolvedValue({});

    service = new AuthService(
      prisma as unknown as PrismaService,
      emailService,
      jwtService,
      config,
    );
  });

  describe('register', () => {
    it('creates a user, a verification token, and sends the verification email', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.user.create as jest.Mock).mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
      });

      const result = await service.register({
        email: 'a@b.com',
        password: 'password123',
      });

      expect(result).toEqual({ id: 'user-1', email: 'a@b.com' });
      expect(prisma.verificationToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: 'user-1' }),
        }),
      );
      expect(emailService.sendVerificationEmail).toHaveBeenCalledWith(
        'a@b.com',
        expect.any(String),
      );
    });

    it('rejects registration when the email is already taken', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'existing',
        email: 'a@b.com',
      });

      await expect(
        service.register({ email: 'a@b.com', password: 'password123' }),
      ).rejects.toThrow(ConflictException);
    });

    it('reports a conflict when another registration takes the email first', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.user.create as jest.Mock).mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );

      await expect(
        service.register({ email: 'a@b.com', password: 'password123' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('validateUser', () => {
    it('returns the user when the password matches', async () => {
      const hashed = await bcrypt.hash('password123', 10);
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
        password: hashed,
        role: 'user',
      });

      const result = await service.validateUser('a@b.com', 'password123');

      expect(result).toEqual({ id: 'user-1', email: 'a@b.com', role: 'user' });
    });

    it('returns null when the password does not match', async () => {
      const hashed = await bcrypt.hash('password123', 10);
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
        password: hashed,
      });

      const result = await service.validateUser('a@b.com', 'wrong-password');

      expect(result).toBeNull();
    });

    it('returns null when no user exists for the email', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

      const result = await service.validateUser('missing@b.com', 'password123');

      expect(result).toBeNull();
    });
  });

  describe('login', () => {
    it('signs a JWT with the user id as sub, and issues+persists a refresh token', async () => {
      const result = await service.login({
        id: 'user-1',
        email: 'a@b.com',
        role: 'user',
      });

      expect(jwtService.sign).toHaveBeenCalledWith({
        sub: 'user-1',
        email: 'a@b.com',
        role: 'user',
      });
      expect(prisma.refreshToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: 'user-1' }),
        }),
      );
      expect(result).toEqual({
        accessToken: 'signed-jwt',
        refreshToken: expect.any(String),
      });
    });
  });

  describe('refresh', () => {
    it('rotates a valid refresh token and issues a new pair', async () => {
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue({
        tokenHash: 'hash',
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 60_000),
        user: { id: 'user-1', email: 'a@b.com', role: 'user' },
      });

      const result = await service.refresh('some-refresh-token');

      expect(prisma.refreshToken.delete).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tokenHash: expect.any(String) } }),
      );
      expect(prisma.refreshToken.create).toHaveBeenCalled();
      expect(result).toEqual({
        accessToken: 'signed-jwt',
        refreshToken: expect.any(String),
      });
    });

    it('throws when the refresh token does not exist', async () => {
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.refresh('missing')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws when the refresh token has expired', async () => {
      (prisma.refreshToken.findUnique as jest.Mock).mockResolvedValue({
        tokenHash: 'hash',
        userId: 'user-1',
        expiresAt: new Date(Date.now() - 60_000),
        user: { id: 'user-1', email: 'a@b.com', role: 'user' },
      });

      await expect(service.refresh('expired')).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('logout', () => {
    it('deletes the matching refresh token', async () => {
      (prisma.refreshToken.delete as jest.Mock).mockResolvedValue({});

      const result = await service.logout('some-refresh-token');

      expect(prisma.refreshToken.delete).toHaveBeenCalled();
      expect(result).toEqual({ loggedOut: true });
    });

    it('is idempotent when the refresh token is already gone', async () => {
      (prisma.refreshToken.delete as jest.Mock).mockRejectedValue(
        new Error('not found'),
      );

      await expect(service.logout('missing')).resolves.toEqual({
        loggedOut: true,
      });
    });
  });

  describe('verifyEmail', () => {
    it('marks the user verified and deletes the token when the token is valid and unexpired', async () => {
      (prisma.verificationToken.findUnique as jest.Mock).mockResolvedValue({
        token: 'tok',
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 60_000),
      });

      const result = await service.verifyEmail('tok');

      expect(result).toEqual({ verified: true });
      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it('throws when the token does not exist', async () => {
      (prisma.verificationToken.findUnique as jest.Mock).mockResolvedValue(
        null,
      );

      await expect(service.verifyEmail('missing')).rejects.toThrow();
    });

    it('throws when the token has expired', async () => {
      (prisma.verificationToken.findUnique as jest.Mock).mockResolvedValue({
        token: 'tok',
        userId: 'user-1',
        expiresAt: new Date(Date.now() - 60_000),
      });

      await expect(service.verifyEmail('tok')).rejects.toThrow();
    });
  });

  describe('forgotPassword', () => {
    it('creates a reset token and emails it when the user exists', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'user-1',
        email: 'a@b.com',
      });

      const result = await service.forgotPassword('a@b.com');

      expect(result).toEqual({ sent: true });
      expect(prisma.passwordResetToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ userId: 'user-1' }),
        }),
      );
      expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith(
        'a@b.com',
        expect.any(String),
      );
    });

    it('returns sent:true without emailing when no user exists, to avoid leaking registered emails', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

      const result = await service.forgotPassword('missing@b.com');

      expect(result).toEqual({ sent: true });
      expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    it('updates the password and deletes the token when valid and unexpired', async () => {
      (prisma.passwordResetToken.findUnique as jest.Mock).mockResolvedValue({
        token: 'tok',
        userId: 'user-1',
        expiresAt: new Date(Date.now() + 60_000),
      });

      const result = await service.resetPassword('tok', 'new-password123');

      expect(result).toEqual({ reset: true });
      expect(prisma.$transaction).toHaveBeenCalled();
      expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
    });

    it('throws when the token has expired', async () => {
      (prisma.passwordResetToken.findUnique as jest.Mock).mockResolvedValue({
        token: 'tok',
        userId: 'user-1',
        expiresAt: new Date(Date.now() - 60_000),
      });

      await expect(
        service.resetPassword('tok', 'new-password123'),
      ).rejects.toThrow();
    });
  });
});
