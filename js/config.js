/**
 * BoardsBuddy Configuration Module
 * 
 * Instructions:
 * 1. Create a free project on https://supabase.com
 * 2. Copy Project URL and Project Anon/Public Key from Project Settings > API
 * 3. Update the values below or inject them via window.BOARDSBUDDY_CONFIG
 */

const CONFIG = {
  // Connected Supabase Project:
  SUPABASE_URL: window.ENV?.SUPABASE_URL || 'https://ccknozgfvwmatdzftlak.supabase.co',
  SUPABASE_ANON_KEY: window.ENV?.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNja25vemdmdndtYXRkemZ0bGFrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5MjIwMDQsImV4cCI6MjEwODQ5ODAwNH0.xUzVHqAOs3nfD-2ttrq0l1rrSjKZ7LbZaTO1uKIFj9s',

  // Storage Buckets
  // Set false to disable localStorage demo fallback even on localhost.
  // Production domains ALWAYS disable demo fallback automatically.
  ALLOW_LOCAL_DEMO_MODE: true,

  STORAGE_BUCKETS: {
    PUBLIC_MATERIALS: 'public-materials',
    MATERIALS: 'study-materials',
    THUMBNAILS: 'chapter-thumbnails',
    AVATARS: 'avatars',
    VIDEOS: 'video-assets'
  },

  // Default App Settings
  DEFAULTS: {
    BOARD_NAME: 'Maharashtra State Board',
    BOARD_CODE: 'MSBSHSE',
    CLASS_NAME: 'Class 10 (SSC)',
    CLASS_CODE: '10'
  },

  // LocalStorage State Keys
  STORAGE_KEYS: {
    THEME: 'boardsbuddy_theme',
    SELECTED_BOARD: 'boardsbuddy_selected_board',
    SELECTED_CLASS: 'boardsbuddy_selected_class',
    SELECTED_BOARD_ID: 'boardsbuddy_selected_board_id',
    SELECTED_CLASS_ID: 'boardsbuddy_selected_class_id',
    SELECTED_SUBJECT: 'boardsbuddy_selected_subject',
    CURRICULUM_CONFIRMED: 'boardsbuddy_curriculum_confirmed',
    USER_SESSION: 'boardsbuddy_user_session',
    MOCK_DB_BOARDS: 'boardsbuddy_mock_boards_v1',
    MOCK_DB_CLASSES: 'boardsbuddy_mock_classes_v1',
    MOCK_DB_RESOURCES: 'boardsbuddy_mock_resources_v1',
    MOCK_DB_CHAPTERS: 'boardsbuddy_mock_chapters_v1',
    MOCK_DB_SUBJECTS: 'boardsbuddy_mock_subjects_v1',
    MOCK_DB_QUIZ_QUESTIONS: 'boardsbuddy_mock_quiz_questions_v1',
    MOCK_DB_QUIZ_ATTEMPTS: 'boardsbuddy_mock_quiz_attempts_v1',
    MOCK_DB_CONTACT_MESSAGES: 'boardsbuddy_mock_contact_messages_v1',
    MOCK_DB_STUDY_TABS: 'boardsbuddy_mock_study_tabs_v1',
    MOCK_DB_AI_SETTINGS: 'boardsbuddy_mock_ai_settings_v1',
    MOCK_DB_VIDEO_LESSONS: 'boardsbuddy_mock_video_lessons_v1',
    MOCK_DB_VIDEO_PROGRESS: 'boardsbuddy_mock_video_progress_v1',
    MOCK_DB_VIDEO_AI_PREP: 'boardsbuddy_mock_video_ai_prep_v1'
  }
};

window.BOARDSBUDDY_CONFIG = CONFIG;
