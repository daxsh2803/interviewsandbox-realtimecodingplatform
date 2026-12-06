jest.mock('dotenv', () => ({ config: jest.fn() }));

describe('Production Config Validation', () => {
  let originalEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.resetModules();
  });

  it('should not throw in development mode', () => {
    process.env.NODE_ENV = 'development';

    expect(() => {
      require('../config');
    }).not.toThrow();
  });

  describe('test database configuration', () => {
    it('should use TEST_DATABASE_URL when NODE_ENV is test', () => {
      process.env.NODE_ENV = 'test';
      process.env.TEST_DATABASE_URL = 'postgresql://localhost:5433/interview_sandbox_test';
      process.env.DATABASE_URL = 'postgresql://localhost:5433/interview_db';

      const config = require('../config');
      expect(config.databaseUrl).toBe('postgresql://localhost:5433/interview_sandbox_test');
    });

    it('should fall back to DATABASE_URL in CI when TEST_DATABASE_URL is unset', () => {
      process.env.NODE_ENV = 'test';
      delete process.env.TEST_DATABASE_URL;
      process.env.CI = 'true';
      process.env.DATABASE_URL = 'postgresql://localhost:5433/interview_db';

      const config = require('../config');
      expect(config.databaseUrl).toBe('postgresql://localhost:5433/interview_db');
    });

    it('should warn when running tests against a non-test database without TEST_DATABASE_URL outside CI', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      process.env.NODE_ENV = 'test';
      delete process.env.TEST_DATABASE_URL;
      delete process.env.CI;
      process.env.DATABASE_URL = 'postgresql://localhost:5433/interview_db';

      const config = require('../config');
      expect(config.databaseUrl).toBe('postgresql://localhost:5433/interview_db');
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('WARNING: Running tests against non-test database')
      );
      warnSpy.mockRestore();
    });
  });

  describe('production validation', () => {
    let exitSpy;
    let errorSpy;

    beforeEach(() => {
      exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      process.env.NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
      process.env.REDIS_URL = 'rediss://localhost:6379';
      process.env.JWT_SECRET = 'secure_secret_key';
      process.env.JUDGE0_CALLBACK_SECRET = 'secure_callback_secret';
    });

    afterEach(() => {
      exitSpy.mockRestore();
      errorSpy.mockRestore();
    });

    it('should exit if DATABASE_URL is missing', () => {
      delete process.env.DATABASE_URL;

      require('../config');

      expect(exitSpy).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('CRITICAL'),
        expect.stringContaining('DATABASE_URL')
      );
    });

    it('should exit if REDIS_URL is missing', () => {
      delete process.env.REDIS_URL;

      require('../config');

      expect(exitSpy).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('CRITICAL'),
        expect.stringContaining('REDIS_URL')
      );
    });

    it('should exit if REDIS_URL is not rediss:// in production', () => {
      process.env.REDIS_URL = 'redis://localhost:6379';

      require('../config');

      expect(exitSpy).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('CRITICAL'),
        expect.stringContaining('REDIS_URL (must use rediss:// in production)')
      );
    });

    it('should exit if JWT_SECRET is missing', () => {
      delete process.env.JWT_SECRET;

      require('../config');

      expect(exitSpy).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('CRITICAL'),
        expect.stringContaining('JWT_SECRET')
      );
    });

    it('should exit if JWT_SECRET is the fallback', () => {
      process.env.JWT_SECRET = 'fallback_secret_do_not_use_in_prod';

      require('../config');

      expect(exitSpy).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('CRITICAL'),
        expect.stringContaining('JWT_SECRET')
      );
    });

    it('should exit if JUDGE0_CALLBACK_SECRET is missing', () => {
      delete process.env.JUDGE0_CALLBACK_SECRET;

      require('../config');

      expect(exitSpy).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('CRITICAL'),
        expect.stringContaining('JUDGE0_CALLBACK_SECRET')
      );
    });

    it('should not exit if all production variables are present', () => {
      require('../config');

      expect(exitSpy).not.toHaveBeenCalled();
    });

    it('should allow redis:// URL in production when REDIS_REQUIRE_TLS=false', () => {
      process.env.REDIS_URL = 'redis://redis:6379';
      process.env.REDIS_REQUIRE_TLS = 'false';

      const config = require('../config');

      expect(exitSpy).not.toHaveBeenCalled();
      expect(config.redisRequireTls).toBe(false);
    });
  });

  describe('CORS, cookie, and database SSL configuration', () => {
    let exitSpy;
    let errorSpy;

    beforeEach(() => {
      exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
      exitSpy.mockRestore();
      errorSpy.mockRestore();
    });

    it('should normalize single and comma-separated VITE_FRONTEND_URL values without trailing slashes', () => {
      process.env.NODE_ENV = 'development';
      process.env.VITE_FRONTEND_URL = 'https://app.example.com///';
      let config = require('../config');
      expect(config.frontendOrigins).toBe('https://app.example.com');

      jest.resetModules();
      process.env.VITE_FRONTEND_URL = ' https://app.example.com/ , https://admin.example.com// ';
      config = require('../config');
      expect(config.frontendOrigins).toEqual([
        'https://app.example.com',
        'https://admin.example.com',
      ]);
    });

    it('should set sameSite none and secure true when COOKIE_SAME_SITE=none even outside production', () => {
      process.env.NODE_ENV = 'development';
      process.env.COOKIE_SAME_SITE = 'None';

      const config = require('../config');
      expect(config.cookieOptions).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'none',
      });
    });

    it('should default cookieOptions to strict+secure in production and lax+insecure in development', () => {
      process.env.NODE_ENV = 'development';
      delete process.env.COOKIE_SAME_SITE;
      let config = require('../config');
      expect(config.cookieOptions).toEqual({
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
      });

      jest.resetModules();
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
      process.env.REDIS_URL = 'rediss://localhost:6379';
      process.env.JWT_SECRET = 'secure_secret_key';
      process.env.JUDGE0_CALLBACK_SECRET = 'secure_callback_secret';
      config = require('../config');
      expect(config.cookieOptions).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
      });
    });

    it('should configure DATABASE_SSL, DATABASE_SSL_REJECT_UNAUTHORIZED, and DATABASE_CA_CERT in production', () => {
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
      process.env.REDIS_URL = 'rediss://localhost:6379';
      process.env.JWT_SECRET = 'secure_secret_key';
      process.env.JUDGE0_CALLBACK_SECRET = 'secure_callback_secret';
      process.env.DATABASE_SSL = 'false';
      process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = 'false';
      process.env.DATABASE_CA_CERT = 'line1\\nline2';

      let config = require('../config');
      expect(config.databaseSsl).toBe(false);
      expect(config.databaseSslRejectUnauthorized).toBe(false);
      expect(config.databaseCaCert).toBe('line1\nline2');

      const mockPoolInstance = { end: jest.fn(), on: jest.fn(), query: jest.fn() };
      const MockPool = jest.fn(() => mockPoolInstance);
      jest.doMock('pg', () => ({ Pool: MockPool }));
      require('../db');
      expect(MockPool).toHaveBeenCalledWith({
        connectionString: 'postgres://user:pass@localhost:5432/db',
      });

      jest.resetModules();
      jest.dontMock('pg');
      process.env.NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgres://user:pass@localhost:5432/db';
      process.env.REDIS_URL = 'rediss://localhost:6379';
      process.env.JWT_SECRET = 'secure_secret_key';
      process.env.JUDGE0_CALLBACK_SECRET = 'secure_callback_secret';
      delete process.env.DATABASE_SSL;
      process.env.DATABASE_SSL_REJECT_UNAUTHORIZED = 'false';
      process.env.DATABASE_CA_CERT = 'line1\\nline2';

      const mockPoolInstance2 = { end: jest.fn(), on: jest.fn(), query: jest.fn() };
      const MockPool2 = jest.fn(() => mockPoolInstance2);
      jest.doMock('pg', () => ({ Pool: MockPool2 }));
      config = require('../config');
      expect(config.databaseSsl).toBe(true);
      require('../db');
      expect(MockPool2).toHaveBeenCalledWith({
        connectionString: 'postgres://user:pass@localhost:5432/db',
        ssl: {
          rejectUnauthorized: false,
          ca: 'line1\nline2',
        },
      });
      jest.dontMock('pg');
    });
  });
});