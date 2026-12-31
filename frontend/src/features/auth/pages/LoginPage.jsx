import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useDispatch, useSelector } from 'react-redux';
import { login } from '../authSlice';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';

const LoginPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, error } = useSelector((s) => s.auth);
  const { register, handleSubmit, formState: { errors } } = useForm();

  useEffect(() => {
    if (location.state?.message) {
      toast.success(location.state.message);
    }
  }, []);

  // const onSubmit = (data) => dispatch(login(data));

  const onSubmit = async (data) => {
  const res = await dispatch(login(data));

  if (res.meta.requestStatus === 'fulfilled') {
    const { permissions, isFirstLogin } = res.payload;
    // CRM-only users (salespeople created in CRM Masters): set their own password at first login, then land in the CRM
    const crmOnly = permissions.length > 0 && permissions.every((p) => typeof p === 'string' && p.startsWith('crm'));
    if (crmOnly && isFirstLogin) {
      navigate('/changePassword');
    } else if (permissions.includes('*') || permissions.includes('dashboard:read')) {
      navigate('/dashboard');
    } else if (permissions.includes('audit:read')) {
      navigate('/audit');
    } else if (permissions.includes('orders:read')) {
      navigate('/orders');
    } else if (permissions.includes('marketing:read')) {
      navigate('/marketing-leads');
    } else if (permissions.includes('finance:read')) {
      navigate('/finance');
    } else if (permissions.includes('crm:read')) {
      navigate('/crm');
    } else if (permissions.includes('serials:manage')) {
      navigate('/serial-management');
    } else {
      navigate('/unauthorized');
    }
  }
};

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-primary-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-primary-600 rounded-2xl mb-4">
            <span className="text-white text-2xl font-bold">S</span>
          </div>
          <h1 className="text-2xl font-bold text-white">Supplier Management</h1>
          <p className="text-slate-400 mt-1">Sign in to your account</p>
        </div>

        {/* Form */}
        <div className="bg-white rounded-2xl shadow-2xl p-8">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div>
              <label className="label">Email address</label>
              <input
                type="email"
                className="input"
                placeholder="admin@example.com"
                {...register('email', { required: 'Email is required' })}
              />
              {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>}
            </div>

            <div>
              <label className="label">Password</label>
              <input
                type="password"
                className="input"
                placeholder="••••••••"
                {...register('password', { required: 'Password is required' })}
              />
              {errors.password && <p className="text-red-500 text-xs mt-1">{errors.password.message}</p>}
            </div>

            <div className="flex justify-end text-sm mt-2">
              <Link
                to="/forgot-password"
                className="text-blue-600 hover:underline"
              >
                Reset Password?
              </Link>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 text-sm p-3 rounded-lg">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full py-3">
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                  Signing in...
                </span>
              ) : (
                'Sign In'
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
