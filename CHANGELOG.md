# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Fixed
- Two registrations with the same email at the same time returned 500 to one of them. It now gets 409.

### Security
- Resetting the password now revokes every refresh token of the account, so a stolen session no longer survives the reset.
