import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/infrastructure/context/AuthContext';
import { userAPI } from '@/infrastructure/repositories/api';
import './ProfilePage.css';

export default function ProfilePage() {
  const { user: authUser, fetchUserProfile } = useAuth();
  const [profile, setProfile] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ fullName: '', phone: '', email: '' });
  const [pwForm, setPwForm] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' });
  const [showPwModal, setShowPwModal] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [loading, setLoading] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const fileInputRef = useRef(null);

  // 2FA States
  const [showEnable2faModal, setShowEnable2faModal] = useState(false);
  const [showDisable2faModal, setShowDisable2faModal] = useState(false);
  const [twoFaSetup, setTwoFaSetup] = useState(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [enableOtp, setEnableOtp] = useState('');
  const [enableLoading, setEnableLoading] = useState(false);
  const [enableError, setEnableError] = useState('');

  const [disableMethod, setDisableMethod] = useState('otp'); // 'otp' | 'password'
  const [disableOtp, setDisableOtp] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [disableLoading, setDisableLoading] = useState(false);
  const [disableError, setDisableError] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);

  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    try {
      const res = await userAPI.getProfile();
      if (res.data.success) {
        setProfile(res.data.data);
        setForm({
          fullName: res.data.data.fullName || '',
          phone: res.data.data.phone || '',
          email: res.data.data.email || '',
        });
      }
    } catch (err) {
      console.error('Lỗi lấy profile:', err);
    }
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await userAPI.updateProfile(form);
      if (res.data.success) {
        setMessage({ type: 'success', text: 'Cập nhật thành công!' });
        setEditing(false);
        fetchProfile();
        fetchUserProfile(); // Cập nhật lại AuthContext
      } else {
        setMessage({ type: 'error', text: res.data.message });
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Cập nhật thất bại!' });
    } finally {
      setLoading(false);
      setTimeout(() => setMessage({ type: '', text: '' }), 3000);
    }
  };

  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      setMessage({ type: 'error', text: 'Vui lòng chọn file ảnh (JPG, PNG, GIF)!' });
      setTimeout(() => setMessage({ type: '', text: '' }), 3000);
      return;
    }

    // Validate size (2MB max)
    if (file.size > 2 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'Ảnh quá lớn! Vui lòng chọn ảnh dưới 2MB.' });
      setTimeout(() => setMessage({ type: '', text: '' }), 3000);
      return;
    }

    setAvatarUploading(true);

    try {
      // Convert to base64
      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64 = event.target.result;
        try {
          const res = await userAPI.uploadAvatar(base64);
          if (res.data.success) {
            setMessage({ type: 'success', text: 'Cập nhật ảnh đại diện thành công!' });
            fetchProfile();
            fetchUserProfile(); // Cập nhật lại AuthContext
          } else {
            setMessage({ type: 'error', text: res.data.message });
          }
        } catch (err) {
          setMessage({ type: 'error', text: 'Upload ảnh thất bại!' });
        } finally {
          setAvatarUploading(false);
          setTimeout(() => setMessage({ type: '', text: '' }), 3000);
        }
      };
      reader.readAsDataURL(file);
    } catch (err) {
      setAvatarUploading(false);
      setMessage({ type: 'error', text: 'Lỗi đọc file ảnh!' });
      setTimeout(() => setMessage({ type: '', text: '' }), 3000);
    }

    // Reset input
    e.target.value = '';
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setMessage({ type: 'error', text: 'Mật khẩu xác nhận không khớp!' });
      return;
    }
    setLoading(true);
    try {
      const res = await userAPI.changePassword({
        oldPassword: pwForm.oldPassword,
        newPassword: pwForm.newPassword,
      });
      if (res.data.success) {
        setMessage({ type: 'success', text: 'Đổi mật khẩu thành công!' });
        setShowPwModal(false);
        setPwForm({ oldPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        setMessage({ type: 'error', text: res.data.message });
      }
    } catch (err) {
      setMessage({ type: 'error', text: 'Đổi mật khẩu thất bại!' });
    } finally {
      setLoading(false);
      setTimeout(() => setMessage({ type: '', text: '' }), 3000);
    }
  };

  const handleStartSetup2fa = async () => {
    setSetupLoading(true);
    setEnableError('');
    setEnableOtp('');
    try {
      const res = await userAPI.setup2fa();
      if (res.data.success) {
        setTwoFaSetup(res.data.data);
        setShowEnable2faModal(true);
      } else {
        setMessage({ type: 'error', text: res.data.message || 'Không thể tạo mã thiết lập 2FA' });
        setTimeout(() => setMessage({ type: '', text: '' }), 3000);
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.message || 'Lỗi khi khởi tạo 2FA' });
      setTimeout(() => setMessage({ type: '', text: '' }), 3000);
    } finally {
      setSetupLoading(false);
    }
  };

  const handleConfirmEnable2fa = async (e) => {
    e.preventDefault();
    if (!enableOtp || enableOtp.trim().length !== 6) {
      setEnableError('Vui lòng nhập đủ 6 chữ số mã xác thực!');
      return;
    }
    setEnableLoading(true);
    setEnableError('');
    try {
      const res = await userAPI.enable2fa({
        otpCode: enableOtp.trim(),
        secret: twoFaSetup?.secret,
      });
      if (res.data.success) {
        setMessage({ type: 'success', text: 'Bật xác thực 2 bước (2FA) thành công!' });
        setShowEnable2faModal(false);
        setTwoFaSetup(null);
        setEnableOtp('');
        fetchProfile();
        fetchUserProfile();
      } else {
        setEnableError(res.data.message || 'Mã xác thực không hợp lệ!');
      }
    } catch (err) {
      setEnableError(err.response?.data?.message || 'Bật 2FA thất bại!');
    } finally {
      setEnableLoading(false);
      setTimeout(() => setMessage({ type: '', text: '' }), 4000);
    }
  };

  const handleConfirmDisable2fa = async (e) => {
    e.preventDefault();
    if (disableMethod === 'otp' && (!disableOtp || disableOtp.trim().length !== 6)) {
      setDisableError('Vui lòng nhập đủ 6 chữ số mã OTP từ Google Authenticator!');
      return;
    }
    if (disableMethod === 'password' && !disablePassword) {
      setDisableError('Vui lòng nhập mật khẩu tài khoản!');
      return;
    }
    setDisableLoading(true);
    setDisableError('');
    try {
      const res = await userAPI.disable2fa({
        otpCode: disableMethod === 'otp' ? disableOtp.trim() : undefined,
        password: disableMethod === 'password' ? disablePassword : undefined,
      });
      if (res.data.success) {
        setMessage({ type: 'success', text: 'Đã tắt xác thực 2 bước (2FA) thành công!' });
        setShowDisable2faModal(false);
        setDisableOtp('');
        setDisablePassword('');
        fetchProfile();
        fetchUserProfile();
      } else {
        setDisableError(res.data.message || 'Xác thực thất bại!');
      }
    } catch (err) {
      setDisableError(err.response?.data?.message || 'Tắt 2FA thất bại!');
    } finally {
      setDisableLoading(false);
      setTimeout(() => setMessage({ type: '', text: '' }), 4000);
    }
  };

  const handleCopySecret = (secret) => {
    if (navigator.clipboard && secret) {
      navigator.clipboard.writeText(secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    }
  };

  const formatBalance = (balance) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(balance);
  };

  const formatDate = (dateStr) => {
    return new Date(dateStr).toLocaleDateString('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  };

  if (!profile) {
    return (
      <div className="profile-loading">
        <div className="spinner"></div>
      </div>
    );
  }

  return (
    <div className="profile-page fade-in">
      <div className="profile-header">
        <h2>Thông tin cá nhân</h2>
      </div>

      {message.text && (
        <div className={`alert alert-${message.type}`}>{message.text}</div>
      )}

      <div className="profile-grid">
        {/* Profile Card */}
        <div className="card profile-card">
          <div className="profile-avatar-section">
            {/* Avatar Upload */}
            <div className="avatar-upload-wrapper" onClick={handleAvatarClick}>
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt="Avatar"
                  className="profile-avatar-img"
                />
              ) : (
                <div className="profile-avatar-large">
                  {(profile.fullName || profile.username).charAt(0).toUpperCase()}
                </div>
              )}
              <div className="avatar-overlay">
                {avatarUploading ? (
                  <div className="avatar-spinner"></div>
                ) : (
                  <>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                      <circle cx="12" cy="13" r="4"></circle>
                    </svg>
                    <span>Đổi ảnh</span>
                  </>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarChange}
                style={{ display: 'none' }}
              />
            </div>
            <h3>{profile.fullName || profile.username}</h3>
            <span className="role-badge">{profile.role}</span>
          </div>
          <div className="profile-stats">
            <div className="stat-item">
              <span className="stat-label">Số dư tiền khả dụng</span>
              <span className="stat-value text-success">{formatBalance(profile.availableBalance ?? profile.balance ?? 0)}</span>
            </div>
            <div className="stat-item">
              <span className="stat-label">Tổng số dư tiền mặt</span>
              <span className="stat-value text-muted" style={{fontSize: '18px'}}>{formatBalance(profile.balance || 0)}</span>
            </div>
            <div className="stat-item">
              <span className="stat-label">Tổng tài sản ròng (NAV)</span>
              <span className="stat-value" style={{fontSize: '18px', fontWeight: 800}}>{formatBalance(profile.totalAssets ?? ((profile.balance || 0) + (profile.stockValue || 0)))}</span>
            </div>
            <div className="stat-item">
              <span className="stat-label">Ngày tham gia</span>
              <span className="stat-value">{formatDate(profile.createdAt)}</span>
            </div>
          </div>
        </div>

        {/* Info Card */}
        <div className="card profile-info-card">
          <div className="card-header">
            <h3>Chi tiết tài khoản</h3>
            {!editing && (
              <button className="btn btn-secondary" onClick={() => setEditing(true)}>
                Chỉnh sửa
              </button>
            )}
          </div>

          {editing ? (
            <form onSubmit={handleUpdateProfile}>
              <div className="form-group">
                <label className="form-label">Họ và tên</label>
                <input
                  type="text"
                  className="form-input"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Email</label>
                <input
                  type="email"
                  className="form-input"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Số điện thoại</label>
                <input
                  type="tel"
                  className="form-input"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)}>
                  Hủy
                </button>
              </div>
            </form>
          ) : (
            <div className="info-list">
              <div className="info-row">
                <span className="info-label">Username</span>
                <span className="info-value">{profile.username}</span>
              </div>
              <div className="info-row">
                <span className="info-label">Họ và tên</span>
                <span className="info-value">{profile.fullName || '—'}</span>
              </div>
              <div className="info-row">
                <span className="info-label">Email</span>
                <span className="info-value">{profile.email}</span>
              </div>
              <div className="info-row">
                <span className="info-label">Số điện thoại</span>
                <span className="info-value">{profile.phone || '—'}</span>
              </div>
            </div>
          )}
        </div>

        {/* Security & 2FA Card */}
        <div className="card profile-security-card">
          <div className="card-header">
            <div>
              <h3>Bảo mật & Xác thực 2FA</h3>
              <p className="security-subtitle">Quản lý phương thức xác thực 2 bước (Google Authenticator) và mật khẩu truy cập</p>
            </div>
          </div>

          <div className="security-item">
            <div className="security-item-info">
              <div className="security-item-title-row">
                <span className="security-item-title">Xác thực 2 bước (TOTP 2FA)</span>
                <span className={`badge-2fa ${profile.is2faEnabled ? 'enabled' : 'disabled'}`}>
                  {profile.is2faEnabled ? '✓ ĐANG BẬT' : '✕ ĐANG TẮT'}
                </span>
              </div>
              <p className="security-item-desc">
                {profile.is2faEnabled
                  ? 'Tài khoản được bảo vệ tối đa: Yêu cầu mã OTP 6 chữ số từ ứng dụng Google Authenticator mỗi khi đăng nhập.'
                  : 'Bảo vệ tài khoản bằng ứng dụng Google Authenticator / Authy để ngăn chặn truy cập trái phép khi lộ mật khẩu.'}
              </p>
            </div>
            <div className="security-item-action">
              {profile.is2faEnabled ? (
                <button
                  type="button"
                  className="btn btn-outline-danger"
                  onClick={() => {
                    setDisableError('');
                    setDisableOtp('');
                    setDisablePassword('');
                    setShowDisable2faModal(true);
                  }}
                >
                  Tắt xác thực 2FA
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleStartSetup2fa}
                  disabled={setupLoading}
                >
                  {setupLoading ? 'Đang tạo mã...' : 'Bật xác thực 2FA'}
                </button>
              )}
            </div>
          </div>

          <div className="card-divider"></div>

          <div className="security-item">
            <div className="security-item-info">
              <div className="security-item-title-row">
                <span className="security-item-title">Mật khẩu tài khoản</span>
              </div>
              <p className="security-item-desc">Đổi mật khẩu định kỳ để nâng cao an toàn cho danh mục đầu tư và tài sản của bạn.</p>
            </div>
            <div className="security-item-action">
              <button className="btn btn-secondary" onClick={() => setShowPwModal(true)}>
                🔒 Đổi mật khẩu
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Enable 2FA Modal */}
      {showEnable2faModal && (
        <div className="modal-overlay" onClick={() => setShowEnable2faModal(false)}>
          <div className="modal-content card modal-2fa-content fade-in" onClick={(e) => e.stopPropagation()}>
            <h3>Thiết lập Xác thực 2 bước (2FA)</h3>

            {enableError && (
              <div className="alert alert-error" style={{ marginBottom: '16px' }}>
                {enableError}
              </div>
            )}

            <div className="setup-steps-list">
              <div className="setup-step">
                <div className="setup-step-header">Bước 1: Quét mã QR bằng ứng dụng Authenticator</div>
                <p className="security-item-desc">
                  Mở ứng dụng <strong>Google Authenticator</strong> hoặc <strong>Authy</strong> trên điện thoại và quét mã QR bên dưới:
                </p>
                {twoFaSetup?.qrCodeBase64 && (
                  <div className="qr-box-wrapper">
                    <img src={twoFaSetup.qrCodeBase64} alt="2FA QR Code" className="qr-box-img" />
                  </div>
                )}
              </div>

              <div className="setup-step">
                <div className="setup-step-header">Bước 2: Hoặc nhập mã khóa thủ công (Secret Key)</div>
                <div className="secret-key-box">
                  <span className="secret-key-text">{twoFaSetup?.secret}</span>
                  <button
                    type="button"
                    className="btn-copy"
                    onClick={() => handleCopySecret(twoFaSetup?.secret)}
                  >
                    {copiedSecret ? '✓ Đã chép' : 'Sao chép'}
                  </button>
                </div>
              </div>

              <div className="setup-step">
                <div className="setup-step-header">Bước 3: Nhập mã xác thực 6 chữ số để kích hoạt</div>
                <form onSubmit={handleConfirmEnable2fa}>
                  <div className="form-group" style={{ marginBottom: '16px' }}>
                    <input
                      type="text"
                      className="form-input otp-digit-input"
                      placeholder="000000"
                      maxLength={6}
                      value={enableOtp}
                      onChange={(e) => {
                        setEnableOtp(e.target.value.replace(/\D/g, ''));
                        setEnableError('');
                      }}
                      autoFocus
                      required
                    />
                  </div>

                  <div className="form-actions" style={{ marginTop: 0 }}>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={enableLoading || enableOtp.length !== 6}
                      style={{ flex: 1 }}
                    >
                      {enableLoading ? 'Đang kích hoạt...' : 'Xác nhận & Bật 2FA'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setShowEnable2faModal(false)}
                    >
                      Hủy
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Disable 2FA Modal */}
      {showDisable2faModal && (
        <div className="modal-overlay" onClick={() => setShowDisable2faModal(false)}>
          <div className="modal-content card modal-2fa-content fade-in" onClick={(e) => e.stopPropagation()}>
            <h3>Tắt Xác thực 2 bước (2FA)</h3>

            <div className="disable-warning">
              ⚠️ <strong>Cảnh báo an toàn:</strong> Tắt xác thực 2 bước sẽ làm giảm mức độ bảo vệ tài khoản. Bất kỳ ai có mật khẩu đều có thể đăng nhập.
            </div>

            {disableError && (
              <div className="alert alert-error" style={{ marginBottom: '16px' }}>
                {disableError}
              </div>
            )}

            <div className="method-tabs">
              <button
                type="button"
                className={`method-tab ${disableMethod === 'otp' ? 'active' : ''}`}
                onClick={() => { setDisableMethod('otp'); setDisableError(''); }}
              >
                Mã Google Authenticator
              </button>
              <button
                type="button"
                className={`method-tab ${disableMethod === 'password' ? 'active' : ''}`}
                onClick={() => { setDisableMethod('password'); setDisableError(''); }}
              >
                Mật khẩu tài khoản
              </button>
            </div>

            <form onSubmit={handleConfirmDisable2fa}>
              {disableMethod === 'otp' ? (
                <div className="form-group" style={{ marginBottom: '20px' }}>
                  <label className="form-label">Nhập mã OTP 6 chữ số</label>
                  <input
                    type="text"
                    className="form-input otp-digit-input"
                    placeholder="000000"
                    maxLength={6}
                    value={disableOtp}
                    onChange={(e) => {
                      setDisableOtp(e.target.value.replace(/\D/g, ''));
                      setDisableError('');
                    }}
                    autoFocus
                    required
                  />
                </div>
              ) : (
                <div className="form-group" style={{ marginBottom: '20px' }}>
                  <label className="form-label">Nhập mật khẩu hiện tại</label>
                  <input
                    type="password"
                    className="form-input"
                    placeholder="Mật khẩu tài khoản"
                    value={disablePassword}
                    onChange={(e) => {
                      setDisablePassword(e.target.value);
                      setDisableError('');
                    }}
                    autoFocus
                    required
                  />
                </div>
              )}

              <div className="form-actions">
                <button
                  type="submit"
                  className="btn btn-outline-danger"
                  disabled={disableLoading || (disableMethod === 'otp' ? disableOtp.length !== 6 : !disablePassword)}
                  style={{ flex: 1 }}
                >
                  {disableLoading ? 'Đang xử lý...' : 'Xác nhận Tắt 2FA'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowDisable2faModal(false)}
                >
                  Hủy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showPwModal && (
        <div className="modal-overlay" onClick={() => setShowPwModal(false)}>
          <div className="modal-content card fade-in" onClick={(e) => e.stopPropagation()}>
            <h3>Đổi mật khẩu</h3>
            <form onSubmit={handleChangePassword}>
              <div className="form-group">
                <label className="form-label">Mật khẩu hiện tại</label>
                <input
                  type="password"
                  className="form-input"
                  value={pwForm.oldPassword}
                  onChange={(e) => setPwForm({ ...pwForm, oldPassword: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Mật khẩu mới</label>
                <input
                  type="password"
                  className="form-input"
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Xác nhận mật khẩu mới</label>
                <input
                  type="password"
                  className="form-input"
                  value={pwForm.confirmPassword}
                  onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                  required
                />
              </div>
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? 'Đang xử lý...' : 'Xác nhận'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setShowPwModal(false)}>
                  Hủy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
