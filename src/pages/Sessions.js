import React, { useEffect, useState, useRef, useMemo, useDeferredValue, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Helmet, HelmetProvider } from 'react-helmet-async';
import '../styles/Sessions.css'; 
import Header from '../components/Header';
import SessionConfirmModal from '../components/SessionConfirmModal';
import NoTopicsExportModal from '../components/NoTopicsExportModal';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faFilePdf, faChevronLeft, faPenToSquare, faTrash, faPlus, faChevronDown, faChevronUp, faMagnifyingGlass, faChartBar, faLandmarkFlag, faXmark, faArrowRight } from '@fortawesome/free-solid-svg-icons';
import Footer from '../components/Footer';
import { useTranslation } from "react-i18next";
import api from '../api/axios';
import { tokenize, createMatcher, highlightParts } from '../utils/fuzzySearch';

// How many matching topics to render before "show more"
const SEARCH_PAGE_SIZE = 50;

function readJson(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}

function writeJson(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch { /* storage full or unavailable: search still works without the cache */ }
}

function formatDateByLanguage(dateString, t) {
    const date = new Date(dateString);
    if (isNaN(date)) return '';
    const months = t('months', { returnObjects: true });
    return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

function termYears(term) {
    if (!term?.termPeriod) return '';
    const [from, to] = term.termPeriod.split(' - ');
    return `${new Date(from).getFullYear()} - ${new Date(to).getFullYear()}`;
}

function HighlightedTitle({ title, words }) {
    return highlightParts(title, words).map((part, i) =>
        part.match
            ? <mark key={i} className="session-search-mark">{part.text}</mark>
            : <React.Fragment key={i}>{part.text}</React.Fragment>
    );
}


function Sessions() {
    const { t } = useTranslation();
    const { municipalityId } = useParams();

    const [sessions, setSessions] = useState([]);
    const [municipalityTerms, setMunicipalityTerms] = useState([]);
    const [loading, setLoading] = useState(true);
    const [termsLoading, setTermsLoading] = useState(true);
    const [exportLoading, setExportLoading] = useState(false);
    const [showModal, setShowModal] = useState(false);
    const [selectedSession, setSelectedSession] = useState(null);
    const [openMenuId, setOpenMenuId] = useState(null);
    const dropdownRefs = useRef({});
    const [showNoTopicsModal, setShowNoTopicsModal] = useState(false);
    const navigate = useNavigate();

    const userInfo = JSON.parse(localStorage.getItem('userInfo')) || {};

    const cachedMunicipalities = JSON.parse(localStorage.getItem('municipalities')) || [];
    const currentMunicipality = cachedMunicipalities.find(m => String(m.id) === String(municipalityId));

    // Fetch Municipality Terms
   useEffect(() => {
    const fetchMunicipalityTerms = async () => {
        const cacheKey = `municipalityMandates_${municipalityId}`;
        const cachedData = localStorage.getItem(cacheKey);

        if (cachedData) {
            setMunicipalityTerms(JSON.parse(cachedData));
            setTermsLoading(false);
            return;
        }

        try {
            const { data } = await api.get(
                `/api/municipality-terms/municipality/${municipalityId}`
            );

            setMunicipalityTerms(data);
            localStorage.setItem(cacheKey, JSON.stringify(data));

        } catch (error) {
            console.error('Error fetching Municipality Terms:', error);
        } finally {
            setTermsLoading(false);
        }
    };

    if (municipalityId) {
        fetchMunicipalityTerms();
    }
}, [municipalityId]);


    // Fetch Sessions
    useEffect(() => {
    const cacheKey = `sessions_${municipalityId}`;
    const cachedSessions = localStorage.getItem(cacheKey);

    if (cachedSessions) {
        setSessions(JSON.parse(cachedSessions));
        setLoading(false);
    }

    const fetchSessions = async () => {
        try {
            const { data } = await api.get(
                `/api/municipalities/${municipalityId}/sessions`
            );

            setSessions(data);
            localStorage.setItem(cacheKey, JSON.stringify(data));

        } catch (error) {
            console.error('Error fetching sessions:', error);
            // 401 / 403 handled globally by interceptor → modal
        } finally {
            setLoading(false);
        }
    };

    if (municipalityId) {
        fetchSessions();
    }

    sessionStorage.removeItem('scrollPosition');
}, [municipalityId]);


    // Scroll to hash if exists
    useEffect(() => {
        const hash = window.location.hash;
        if (hash) {
            const element = document.getElementById(hash.substring(1));
            if (element) element.scrollIntoView({ behavior: 'smooth' });
        }
    }, [sessions]);

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event) => {
            let insideDropdown = false;
            Object.values(dropdownRefs.current).forEach(ref => {
                if (ref && ref.contains(event.target)) insideDropdown = true;
            });
            if (!insideDropdown) setOpenMenuId(null);
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // ---------- TOPIC SEARCH (which session is a topic in?) ----------
    const titlesCacheKey = `topicTitles_${municipalityId}`;
    const [topicTitles, setTopicTitles] = useState(null); // null = not loaded yet
    const [titlesLoading, setTitlesLoading] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const deferredQuery = useDeferredValue(searchQuery);
    const [shownCount, setShownCount] = useState(SEARCH_PAGE_SIZE);
    const searchInputRef = useRef(null);
    const titlesRequested = useRef(false);

    // Loaded on first use only: show the cached titles at once, refresh them in the background
    const loadTopicTitles = useCallback(async () => {
        if (titlesRequested.current || !municipalityId) return;
        titlesRequested.current = true;

        const cached = readJson(titlesCacheKey);
        if (Array.isArray(cached)) setTopicTitles(cached);
        else setTitlesLoading(true);

        try {
            const { data } = await api.get(`/api/municipalities/${municipalityId}/topics/titles`);
            setTopicTitles(data);
            writeJson(titlesCacheKey, data);
        } catch (error) {
            console.error('Error fetching topic titles:', error);
            titlesRequested.current = false; // allow a retry on next focus
        } finally {
            setTitlesLoading(false);
        }
    }, [municipalityId, titlesCacheKey]);

    // Reset when switching municipality
    useEffect(() => {
        titlesRequested.current = false;
        setTopicTitles(null);
        setSearchQuery('');
    }, [municipalityId]);

    const isSearching = deferredQuery.trim().length > 0;
    const clearSearch = () => setSearchQuery('');

    useEffect(() => { setShownCount(SEARCH_PAGE_SIZE); }, [deferredQuery]);

    // Normalize + split every title into words once, when the titles load,
    // instead of again for every title on every keystroke
    const preparedTitles = useMemo(
        () => (topicTitles || []).map(topic => ({ topic, tokens: tokenize(topic.title) })),
        [topicTitles]
    );

    // Results grouped by session: newest sessions first, agenda order inside a session
    const searchResults = useMemo(() => {
        if (!isSearching || !topicTitles) return { groups: [], total: 0, sessionCount: 0 };

        const sessionById = new Map(sessions.map(s => [s.id, s]));
        const termById = new Map(municipalityTerms.map(term => [term.id, term]));
        const match = createMatcher(deferredQuery);

        const hits = [];
        for (const { topic, tokens } of preparedTitles) {
            const session = sessionById.get(topic.sessionId);
            if (!session) continue; // session not visible / deleted
            const m = match(tokens);
            if (m) hits.push({ topic, session, words: m.words });
        }

        hits.sort((a, b) =>
            (new Date(b.session.date) - new Date(a.session.date)) ||
            (b.session.id - a.session.id) ||
            ((a.topic.orderId ?? 0) - (b.topic.orderId ?? 0)));

        const total = hits.length;
        const groups = [];
        for (const hit of hits.slice(0, shownCount)) {
            let group = groups[groups.length - 1];
            if (!group || group.session.id !== hit.session.id) {
                group = {
                    session: hit.session,
                    term: termById.get(hit.session.municipalityMandateId),
                    hits: [],
                };
                groups.push(group);
            }
            group.hits.push(hit);
        }
        const sessionCount = new Set(hits.map(h => h.session.id)).size;
        return { groups, total, sessionCount };
    }, [isSearching, topicTitles, preparedTitles, sessions, municipalityTerms, deferredQuery, shownCount]);

    // Newest term: its sessions show without a term header in the grid, so no term label in results either
    const newestTermId = useMemo(() => {
        const sorted = [...municipalityTerms].sort((a, b) =>
            new Date(b.termPeriod.split(' - ')[0]) - new Date(a.termPeriod.split(' - ')[0]));
        return sorted[0]?.id;
    }, [municipalityTerms]);

    const topicsPagePath = userInfo.role === 'ROLE_PRESENTER' ? 'topics-presentation' : 'topics';

    // "/" or Ctrl/Cmd+K focuses the search box
    useEffect(() => {
        const onKey = (e) => {
            const tag = e.target?.tagName;
            const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
            if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
                e.preventDefault();
                searchInputRef.current?.focus();
                searchInputRef.current?.select();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const handleDeleteClick = (session) => {
        setSelectedSession(session);
        setShowModal(true);
    };

    const handleCloseModal = () => {
        setShowModal(false);
        setSelectedSession(null);
    };

    const handleConfirmDelete = async () => {
    if (!selectedSession) return;

    try {
        await api.delete(`/api/sessions/delete/${selectedSession.id}`);

        // Update local state
        setSessions(prev =>
            prev.filter(s => s.id !== selectedSession.id)
        );

        handleCloseModal();

    } catch (error) {
        console.error('Error deleting session:', error);
        // 401 / 403 handled globally by Axios interceptor
    }
};


   const handleExportClick = async (sessionId, sessionName) => {
    setExportLoading(true);

    try {
        const response = await api.get(
            `/api/sessions/export/${sessionId}`,
            {
                responseType: 'blob',
                validateStatus: status =>
                    status === 200 || status === 204
            }
        );

        if (response.status === 204) {
            setShowNoTopicsModal(true);
            return;
        }

        // ✅ Normal PDF download
        const blob = new Blob([response.data], { type: 'application/pdf' });
        const url = window.URL.createObjectURL(blob);

        const cleanFilename = sessionName
            ? sessionName
                .replace(/[<>:"/\\|?*]+/g, '')
                .replace(/\s+/g, '_') + '.pdf'
            : `session_${sessionId}.pdf`;

        const a = document.createElement('a');
        a.href = url;
        a.download = cleanFilename;
        document.body.appendChild(a);
        a.click();

        a.remove();
        window.URL.revokeObjectURL(url);

    } catch (error) {
        console.error('Error exporting session:', error);
    } finally {
        setExportLoading(false);
    }
};



    // Group sessions by municipalityMandateId
    const sessionsByMandate = [...municipalityTerms]
        .sort((a, b) => new Date(b.termPeriod.split(' - ')[0]) - new Date(a.termPeriod.split(' - ')[0])) // newest first
        .map(term => {
            const termSessions = sessions
                .filter(s => s.municipalityMandateId === term.id)
                .sort((a, b) => new Date(b.date) - new Date(a.date)); // newest sessions first
            return { term, sessions: termSessions };
        });

    const hasMunicipalityMandate = municipalityTerms.length > 0;

    const canAddSession =
    hasMunicipalityMandate &&
    (
        (
            (userInfo.role === 'ROLE_PRESIDENT' || userInfo.role === 'ROLE_EDITOR') &&
            userInfo.status === "ACTIVE" &&
            municipalityId === userInfo.municipalityId
        ) ||
        userInfo.role === 'ROLE_ADMIN'
    );

    return (
        <div className="sessions-container">
            <HelmetProvider>
                <Helmet>
                    <title>{t('session.title')}</title>
                </Helmet>
            </HelmetProvider>

            <Header />

            <main className="session-body-container">
               <div className={`session-header 
                ${sessions.length === 0 ? 'session-header-empty' : ''}`}>

                {/* Back Button above the title */}
               

                <div className='session-header-div'>

                <div className="session-back-button-wrapper">
                   <button
                        className="back-button"
                        onClick={() => navigate('/municipalities')}
                    >
                        <span className="back-icon">
                            <FontAwesomeIcon icon={faChevronLeft} />
                        </span>
                        <span className="back-text">{t('common.back')}</span>
                    </button>
                </div>
                    <div className="session-title-with-flag">
                        <h1 className="session-header-title">{t('session.title')}</h1>
                        {currentMunicipality?.flagImage && (
                            <img
                                src={`data:image/png;base64,${currentMunicipality.flagImage}`}
                                alt="flag"
                                className="session-municipality-flag"
                            />
                        )}
                    </div>
                    <p>{t('session.subtitle')}</p>
                </div>

                {canAddSession && (
                    <div className="session-button-container">
                        <a href={`/municipalities/${municipalityId}/sessions/add-form`}>
                            <button className="entity-add-button">
                                {t('common.add')} <FontAwesomeIcon icon={faPlus} />
                            </button>
                        </a>
                    </div>
                )}
            </div>

                {!loading && !termsLoading && sessions.length > 0 && (
                    <div className="session-search-wrapper">
                        <div className={`session-search ${searchQuery ? 'has-value' : ''}`} role="search">
                            <FontAwesomeIcon icon={faMagnifyingGlass} className="session-search-icon" aria-hidden="true" />
                            <input
                                ref={searchInputRef}
                                type="search"
                                className="session-search-input"
                                placeholder={t('session.searchPlaceholder')}
                                aria-label={t('session.searchPlaceholder')}
                                value={searchQuery}
                                onFocus={loadTopicTitles}
                                onChange={(e) => { loadTopicTitles(); setSearchQuery(e.target.value); }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                        clearSearch();
                                        e.currentTarget.blur();
                                    } else if (e.key === 'Enter') {
                                        // Phones: "Search" key closes the keyboard so results are visible
                                        e.preventDefault();
                                        e.currentTarget.blur();
                                    }
                                }}
                                autoComplete="off"
                                autoCorrect="off"
                                spellCheck="false"
                                enterKeyHint="search"
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    className="session-search-clear"
                                    onClick={() => { clearSearch(); searchInputRef.current?.focus(); }}
                                    aria-label={t('session.searchClear')}
                                >
                                    <FontAwesomeIcon icon={faXmark} />
                                </button>
                            )}
                        </div>
                        <div className="session-search-count" aria-live="polite">
                            {isSearching && topicTitles && searchResults.total > 0 &&
                                t('session.searchResults', {
                                    count: searchResults.total,
                                    sessions: searchResults.sessionCount,
                                })}
                        </div>
                    </div>
                )}

                {loading || termsLoading ? (
                    <div className="loading-spinner">
                        <img src={`${process.env.PUBLIC_URL}/images/loading.svg`} alt="Loading..." />
                    </div>
                ) : (
                    <>
                    {isSearching && (
                    <div className="session-search-results">
                        {(titlesLoading || !topicTitles) ? (
                            <div className="loading-spinner">
                                <img src={`${process.env.PUBLIC_URL}/images/loading.svg`} alt="Loading..." />
                            </div>
                        ) : searchResults.total === 0 ? (
                            <div className="session-search-empty" role="status">
                                <FontAwesomeIcon icon={faMagnifyingGlass} className="session-search-empty-icon" />
                                <p>{t('session.searchNoResults', { query: searchQuery.trim() })}</p>
                                <button type="button" className="session-search-empty-clear" onClick={clearSearch}>
                                    {t('session.searchClear')}
                                </button>
                            </div>
                        ) : (
                            <>
                                {searchResults.groups.map(({ session, term, hits }) => (
                                    <section key={session.id} className="session-search-group">
                                        <a
                                            className="session-search-group-header"
                                            href={`/municipalities/${municipalityId}/sessions/${session.id}/${topicsPagePath}`}
                                        >
                                            <span className="session-search-group-name">{session.name}</span>
                                            <span className="session-search-group-meta">
                                                {formatDateByLanguage(session.date, t)}
                                                {term && term.id !== newestTermId && (
                                                    <span className="session-search-term">{termYears(term)}</span>
                                                )}
                                            </span>
                                        </a>
                                        <ul className="session-search-list">
                                            {hits.map(({ topic, words }) => (
                                                <li key={topic.topicId}>
                                                    <a
                                                        className="session-search-item"
                                                        href={`/municipalities/${municipalityId}/sessions/${session.id}/${topicsPagePath}#topic-${topic.topicId}`}
                                                    >
                                                        <span className="session-search-item-title">
                                                            <HighlightedTitle title={topic.title} words={words} />
                                                        </span>
                                                        <FontAwesomeIcon icon={faArrowRight} className="session-search-item-arrow" aria-hidden="true" />
                                                    </a>
                                                </li>
                                            ))}
                                        </ul>
                                    </section>
                                ))}
                                {searchResults.total > shownCount && (
                                    <button
                                        type="button"
                                        className="session-search-more"
                                        onClick={() => setShownCount(c => c + SEARCH_PAGE_SIZE)}
                                    >
                                        {t('session.searchShowMore', { count: searchResults.total - shownCount })}
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                    )}

                    {/* While searching the grid stays in the page but hidden: it keeps setting the
                        body width, so the header (title + add button) does not move */}
                    <div className={isSearching ? 'session-grid-hidden' : undefined} aria-hidden={isSearching || undefined}>
                        {/* Newest mandate sessions first, without header */}
                        {sessionsByMandate.length > 0 && sessionsByMandate[0].sessions.length > 0 && (
                            <div className="session-grid-container size-3">
                                {sessionsByMandate[0].sessions.map(session => (
                                    <SessionItem
                                        key={session.id}
                                        session={session}
                                        term={sessionsByMandate[0].term}
                                        municipalityId={municipalityId}
                                        userInfo={userInfo}
                                        openMenuId={openMenuId}
                                        setOpenMenuId={setOpenMenuId}
                                        dropdownRefs={dropdownRefs}
                                        handleDeleteClick={handleDeleteClick}
                                        handleExportClick={handleExportClick}
                                        t={t}
                                    />
                                ))}
                            </div>
                        )}

                        {/* Older mandates with headers */}
                        {sessionsByMandate.slice(1).map(({ term, sessions: termSessions }) => (
                            <div key={term.id} className="session-mandate-group">
                                <h3 className="mandate-header">
                                    {new Date(term.termPeriod.split(' - ')[0]).getFullYear()} - {new Date(term.termPeriod.split(' - ')[1]).getFullYear()}
                                </h3>
                                <hr />
                                <div className="session-grid-container size-3">
                                    {termSessions.map(session => (
                                        <SessionItem
                                            key={session.id}
                                            session={session}
                                            term={term}
                                            municipalityId={municipalityId}
                                            userInfo={userInfo}
                                            openMenuId={openMenuId}
                                            setOpenMenuId={setOpenMenuId}
                                            dropdownRefs={dropdownRefs}
                                            handleDeleteClick={handleDeleteClick}
                                            handleExportClick={handleExportClick}
                                            t={t}
                                        />
                                    ))}
                                </div>
                            </div>
                        ))}

                         {(sessionsByMandate.length === 0 ||
                            sessionsByMandate.every(m => m.sessions.length === 0)) && (
                            <div className="no-sessions-message">
                                {t('session.noSessions')}
                            </div>
                        )}
                    </div>
                    </>
                )}

                {exportLoading && (
                    <div className="modal-overlay">
                        <div className="export-loading-spinner">
                            <img src={`${process.env.PUBLIC_URL}/images/loading.svg`} alt={t('session.exportLoading')} />
                        </div>
                    </div>
                )}

                <SessionConfirmModal
                    show={showModal}
                    onClose={handleCloseModal}
                    onConfirm={handleConfirmDelete}
                    sessionName={selectedSession ? selectedSession.name : ''}
                />

                <NoTopicsExportModal
                    show={showNoTopicsModal}
                    onClose={() => setShowNoTopicsModal(false)}
                />
            </main>

            {!loading && !termsLoading && <Footer />}
        </div>
    );
}

const SessionItem = ({ session, term, municipalityId, userInfo, openMenuId, setOpenMenuId, dropdownRefs, handleDeleteClick, handleExportClick, t }) => {
    const twoMonthsAgo = new Date();
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
    const isLocked = userInfo.role !== 'ROLE_ADMIN' && new Date(session.date) < twoMonthsAgo;

    const formatDateByLanguage = (dateString, t) => {
        const date = new Date(dateString);
        if (isNaN(date)) return '';
        const months = t('months', { returnObjects: true });
        const day = date.getDate();
        const month = months[date.getMonth()];
        const year = date.getFullYear();
        return `${day} ${month} ${year}`;
    };

    return (
        <div className="session-item">
            <span id={`session-${session.id}`} className="id-selector-session"></span>

            <img
                src={
                    term.termImage
                        ? `data:image/jpeg;base64,${term.termImage}`
                        : "/images/session-image.jpg"
                }
                alt="Term"
                className="session-image"
            />
            <div className="session-info">
                <div className="session-text">
                    <h2 className='session-name'>{session.name}</h2>
                    <p className='session-date'>{formatDateByLanguage(session.date, t)}</p>
                </div>

                <div className="all-session-buttons d-flex flex-row justify-content-between align-items-start w-100">
                    <div className="w-50 pe-2">
                        <a
                            href={`/municipalities/${municipalityId}/sessions/${session.id}/${userInfo.role === 'ROLE_PRESENTER' ? 'topics-presentation' : 'topics'}`}
                            className="button-see-content w-100"
                        >
                            {userInfo.role === 'ROLE_PRESENTER'
                                ? t('session.present')
                                : (<>{t('session.view')} <FontAwesomeIcon icon={faMagnifyingGlass} /></>)
                            }
                        </a>
                    </div>

                    <div className="w-50">
                        <div
                            className="admin-dropdown-wrapper w-100"
                            ref={(el) => (dropdownRefs.current[session.id] = el)}
                        >
                           <button
    className={`button-option-content w-100 ${openMenuId === session.id ? "active" : ""}`}
    onClick={() => setOpenMenuId(openMenuId === session.id ? null : session.id)}
>
    {t('session.options')} <FontAwesomeIcon icon={openMenuId === session.id ? faChevronUp : faChevronDown} />
</button>

                            {openMenuId === session.id && (
                                <div className="admin-dropdown">
                                    <button
                                        className="dropdown-item"
                                        onClick={() => {
                                            handleExportClick(session.id, session.name);
                                            setOpenMenuId(null);
                                        }}
                                    >
                                        <FontAwesomeIcon icon={faFilePdf} /> {t('session.export')}
                                    </button>

                                    <a
                                        className="dropdown-item"
                                        href={`/municipalities/${municipalityId}/sessions/${session.id}/commissions`}
                                    >
                                        <FontAwesomeIcon icon={faLandmarkFlag} /> {t('session.commissions')}
                                    </a>

                                    {userInfo.role === 'ROLE_ADMIN' && (
                                        <a
                                            className="dropdown-item"
                                            href={`/municipalities/${municipalityId}/sessions/${session.id}/statistics`}
                                        >
                                            <FontAwesomeIcon icon={faChartBar} /> {t('statistics.title')}
                                        </a>
                                    )}

                                    {!isLocked && ((
                                        (userInfo.role === 'ROLE_PRESIDENT' || userInfo.role === 'ROLE_EDITOR') &&
                                        userInfo.status === "ACTIVE" &&
                                        municipalityId === userInfo.municipalityId &&
                                        Array.isArray(userInfo.municipalityTermIds) &&
                                        userInfo.municipalityTermIds.includes(session.municipalityMandateId)
                                    )
                                        || userInfo.role === 'ROLE_ADMIN') && (
                                        <>
                                            <a
                                                className="dropdown-item"
                                                href={`/municipalities/${municipalityId}/sessions/edit/${session.id}`}
                                            >
                                                <FontAwesomeIcon icon={faPenToSquare} /> {t('common.edit')}
                                            </a>
                                            <button
                                                className="dropdown-item delete"
                                                onClick={() => {
                                                    handleDeleteClick(session);
                                                    setOpenMenuId(null);
                                                }}
                                            >
                                                <FontAwesomeIcon icon={faTrash} /> {t('session.delete')}
                                            </button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Sessions;
